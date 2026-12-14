export interface Message {
  role: 'user' | 'assistant'
  content: string
}

import type { NoticeKind } from '../core/notices'
import type { Attribution, Citation } from '../core/model'

export interface ActivityStart {
  type: 'activity'
  phase: 'start'
  id: string
  tool: string
  label: string
}

export interface ActivityEnd {
  type: 'activity'
  phase: 'end'
  id: string
  tool: string
  label: string
  status: 'done' | 'error'
  durationMs: number
}

export type StreamItem =
  | string
  | { type: 'suggestions'; items: string[] }
  | { type: 'notice'; kind: NoticeKind; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'sources'; queries?: string[]; sources: Citation[]; attribution?: Attribution }
  | ActivityStart
  | ActivityEnd

export type FunctionExecutor = (name: string, args: unknown) => Promise<Record<string, unknown>>

export interface AIProvider {
  chatStream(
    history: Message[],
    newMessage: string,
    executeFn: FunctionExecutor,
    signal?: AbortSignal
  ): AsyncIterable<StreamItem>
}

export interface TitleGenerator {
  generateTitle(message: string): Promise<string>
}
