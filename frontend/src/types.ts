export interface Conversation {
  id: string
  title: string
  lastMessage: string
  updatedAt: string
}

export interface Message {
  role: 'user' | 'assistant'
  content: string
  createdAt: string
  suggestions?: string[]
  parts?: Part[]
  status?: MessageStatus
}

export interface TextPart {
  id: string
  index: number
  type: 'text'
  text: string
}

export type Part = TextPart

export type MessageStatus = 'complete' | 'interrupted' | 'error'

export type EndReason =
  | 'max_tokens'
  | 'step_limit'
  | 'deadline'
  | 'cancelled'
  | 'content_filter'
  | 'error'

export type PartEvent =
  | { type: 'part.start'; index: number; part: Part }
  | { type: 'part.delta'; index: number; delta: { text: string } }
  | { type: 'part.end'; index: number; part: Part }

export interface MessageEnd {
  status: MessageStatus
  reason?: EndReason
}
