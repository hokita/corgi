import type { EndReason, MessageStatus, Part, PartEvent } from '../core/parts'
import type { OutputMode } from '../ui/outputMode'

export interface CreateConversationRequest {
  message: string
  protocol?: number
  components?: unknown
  outputMode?: unknown
  clientMessageId?: unknown
}

export interface SendMessageRequest {
  message?: string
  action?: unknown
  protocol?: number
  components?: unknown
  outputMode?: unknown
  clientMessageId?: unknown
}

export interface ConversationSummary {
  id: string
  title: string
  lastMessage: string
  updatedAt: string
  outputMode: OutputMode
}

export interface MessageResponse {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
  suggestions?: string[]
  parts?: Part[]
  status?: MessageStatus
  outputMode?: OutputMode
}

export interface EnglishMistakeData {
  originalText: string
  correctedText: string
  category: string
  severity: string
  patternKey: string
  type: 'mistake' | 'suggestion'
}

export interface EnglishMistakeDoc extends EnglishMistakeData {
  id: string
  uid: string
  conversationId: string
  createdAt: string
}

export interface GetMistakesParams {
  startDate?: string
  endDate?: string
  category?: string
  limit?: number
}

export type SSEEvent =
  | { type: 'meta'; v?: 2; conversationId: string; title: string }
  | { type: 'message.start'; messageId: string }
  | PartEvent
  | { type: 'message.end'; status: MessageStatus; reason?: EndReason }
  | { type: 'chunk'; text: string }
  | { type: 'suggestions'; items: string[] }
  | { type: 'progress'; message: string }
  | { type: 'done' }
  | { type: 'error'; message: string }

export interface AlreadySentResponse {
  error: 'Message already sent'
  conversationId: string
}

export interface ErrorResponse {
  error: string
}
