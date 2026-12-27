export interface Message {
  role: 'user' | 'assistant'
  content: string
}

import type { NoticeKind } from '../core/notices'
import type { Attribution, Citation, Usage } from '../core/model'
import type {
  ChartProps,
  DiagramProps,
  FlashcardsProps,
  SequenceProps,
  TableProps,
} from '../ui/shared/catalog'
import type { OutputMode } from '../ui/outputMode'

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

export type UiComponent = 'table' | 'chart' | 'diagram' | 'sequence' | 'flashcards'

export type RenderComponent = UiComponent | 'openui' | 'a2ui'

interface OpenUIProps {
  source: string
}

interface A2UIProps {
  messages: unknown[]
}

interface UiItemBase {
  type: 'ui'
  version: number
  fallbackText: string
}

export type UiItem =
  | (UiItemBase & { component: 'table'; props: TableProps })
  | (UiItemBase & { component: 'bar_chart' | 'line_chart'; props: ChartProps })
  | (UiItemBase & { component: 'flowchart' | 'state_diagram'; props: DiagramProps })
  | (UiItemBase & { component: 'sequence_diagram'; props: SequenceProps })
  | (UiItemBase & { component: 'flashcards'; props: FlashcardsProps })
  | (UiItemBase & { component: 'openui'; props: OpenUIProps })
  | (UiItemBase & { component: 'a2ui'; props: A2UIProps })

export type StreamItem =
  | string
  | { type: 'suggestions'; items: string[] }
  | { type: 'notice'; kind: NoticeKind; text: string; source?: string; fallbackText?: string }
  | { type: 'reasoning'; text: string }
  | { type: 'sources'; queries?: string[]; sources: Citation[]; attribution?: Attribution }
  | ActivityStart
  | ActivityEnd
  | UiItem

export interface TurnOptions {
  outputMode: OutputMode
  requestedMode?: OutputMode
  onDecodeErrors?: (errors: string[]) => void
  onSuggestionError?: (err: unknown) => void
  onSuggestionUsage?: (usage: Usage | undefined) => void
}

export type FunctionExecutor = (name: string, args: unknown) => Promise<Record<string, unknown>>

export interface AIProvider {
  effectiveMode(mode: OutputMode): OutputMode
  chatStream(
    history: Message[],
    newMessage: string,
    executeFn: FunctionExecutor,
    signal?: AbortSignal,
    turn?: TurnOptions
  ): AsyncIterable<StreamItem>
}

export interface TitleGenerator {
  generateTitle(message: string): Promise<string>
}
