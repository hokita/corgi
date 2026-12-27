import type { Message } from '../providers/AIProvider'

export type JsonSchemaType =
  | 'object'
  | 'array'
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'null'

export interface JsonSchema {
  type?: JsonSchemaType | JsonSchemaType[]
  description?: string
  properties?: Record<string, JsonSchema>
  required?: string[]
  items?: JsonSchema
  anyOf?: JsonSchema[]
  enum?: Array<string | number>
  additionalProperties?: false
  minItems?: number
  maxItems?: number
  minLength?: number
  maxLength?: number
}

export interface ToolSpec {
  name: string
  description: string
  inputSchema: JsonSchema
}

export interface ToolCall {
  callId: string
  name: string
  args: unknown
}

export interface ToolResult {
  callId: string
  name: string
  result: Record<string, unknown>
}

export interface Usage {
  input?: number
  output?: number
  reasoning?: number
  total?: number
}

export interface ProviderState {
  readonly adapter: string
  readonly data: unknown
}

export type StopReason = 'complete' | 'tool_calls' | 'max_tokens' | 'content_filter' | 'other'

type BuiltinTool = 'web_search'

export interface Citation {
  title: string
  url: string
  domain?: string
}

export interface Attribution {
  provider: string
  html: string
}

export type StepEvent =
  | { type: 'reasoning.delta'; text: string }
  | { type: 'text.delta'; text: string }
  | { type: 'citations'; queries?: string[]; sources: Citation[]; attribution?: Attribution }
  | { type: 'tool_call'; call: ToolCall }
  | { type: 'builtin_tool'; tool: BuiltinTool; phase: 'start' | 'end'; callId: string }
  | {
      type: 'step.end'
      reason: StopReason
      usage?: Usage
      providerState: ProviderState
      raw?: { stopReason?: string }
    }

export interface CompletedStep {
  providerState: ProviderState
  results: ToolResult[]
}

export interface StepRequest {
  system: string
  history: Message[]
  userMessage: string
  previousSteps: CompletedStep[]
  tools: ToolSpec[]
  builtinTools: BuiltinTool[]
  maxOutputTokens: number
  reasoning?: { summaries: boolean }
  signal: AbortSignal
}

type StructuredPurpose = 'suggestions' | 'title'

export interface StructuredRequest {
  purpose: StructuredPurpose
  system?: string
  prompt: string
  schema: JsonSchema
  maxOutputTokens?: number
  signal?: AbortSignal
  onUsage?: (usage: Usage | undefined) => void
}

export interface ModelAdapter {
  readonly name: string
  streamStep(req: StepRequest): AsyncIterable<StepEvent>
  generateStructured(req: StructuredRequest): Promise<unknown>
}

export class ModelBlockedError extends Error {
  constructor(reason: string) {
    super(`Model response was blocked: ${reason}`)
    this.name = 'ModelBlockedError'
  }
}
