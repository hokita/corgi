import { startObservation } from '@langfuse/tracing'
import type { AIProvider, FunctionExecutor, Message, StreamItem } from '../providers/AIProvider'
import { errorMessage, toTraceValue } from '../config/langfuse'
import { CHAT_SYSTEM_PROMPT } from '../prompts/chat'
import { SUGGESTION_SYSTEM_PROMPT, buildSuggestionPrompt } from '../prompts/suggestions'
import { chatToolSpecs } from '../tools/registry'
import { ModelBlockedError } from './model'
import type { CompletedStep, ModelAdapter, StepRequest, ToolCall, ToolResult } from './model'
import { RepetitionGuard } from './repetitionGuard'
import {
  SUGGESTION_MAX_OUTPUT_TOKENS,
  SUGGESTION_SCHEMA,
  SUGGESTION_TIMEOUT_MS,
  parseSuggestions,
} from './suggestions'

export const TRUNCATION_NOTICE = '\n\n*⚠️ Response truncated — output token limit reached.*'

export const REPETITION_NOTICE = '\n\n*⚠️ Response stopped — the model was repeating itself.*'

const MAX_OUTPUT_TOKENS = 15000

export interface AgentLoopOptions {
  webSearch: boolean
}

interface TurnState {
  reply: string
  hasText: boolean
  stopped: boolean
}

interface StepOutcome {
  completed: CompletedStep
  hadToolCalls: boolean
}

function currentJstDatetime(): string {
  return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Tokyo' }).replace('T', ' ') + ' JST'
}

export class AgentLoop implements AIProvider {
  constructor(
    private readonly adapter: ModelAdapter,
    private readonly options: AgentLoopOptions
  ) {}

  async *chatStream(
    history: Message[],
    newMessage: string,
    executeFn: FunctionExecutor,
    signal?: AbortSignal
  ): AsyncIterable<StreamItem> {
    if (signal?.aborted) return
    const abort = new AbortController()
    const cancel = () => abort.abort()
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      yield* this.runTurn(history, newMessage, executeFn, abort)
    } catch (err) {
      if (!signal?.aborted) throw err
    } finally {
      signal?.removeEventListener('abort', cancel)
    }
  }

  private async *runTurn(
    history: Message[],
    newMessage: string,
    executeFn: FunctionExecutor,
    abort: AbortController
  ): AsyncIterable<StreamItem> {
    const state: TurnState = { reply: '', hasText: false, stopped: false }
    const baseRequest: StepRequest = {
      system: `The current date and time is ${currentJstDatetime()}. ` + CHAT_SYSTEM_PROMPT,
      history,
      userMessage: newMessage,
      previousSteps: [],
      tools: chatToolSpecs,
      builtinTools: this.options.webSearch ? ['web_search'] : [],
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      signal: abort.signal,
    }

    const first = yield* this.runStep(baseRequest, executeFn, state, abort)
    if (first?.hadToolCalls && !state.hasText && !state.stopped) {
      yield* this.runStep(
        { ...baseRequest, previousSteps: [first.completed] },
        undefined,
        state,
        abort
      )
    }

    if (state.stopped || abort.signal.aborted || !state.reply.trim()) return
    const suggestions = await this.generateSuggestions(
      history,
      newMessage,
      state.reply,
      abort.signal
    )
    if (suggestions.length > 0) yield { type: 'suggestions', items: suggestions }
  }

  private async *runStep(
    request: StepRequest,
    executeFn: FunctionExecutor | undefined,
    state: TurnState,
    abort: AbortController
  ): AsyncGenerator<string, StepOutcome | undefined> {
    const guard = new RepetitionGuard()
    const results: ToolResult[] = []
    for await (const event of this.adapter.streamStep(request)) {
      if (abort.signal.aborted) return undefined
      if (event.type === 'text.delta') {
        if (!event.text) continue
        state.hasText = true
        if (guard.append(event.text)) {
          console.warn('[agent] repetition loop detected; aborting the request')
          state.stopped = true
          abort.abort()
          state.reply += REPETITION_NOTICE
          yield REPETITION_NOTICE
          return undefined
        }
        state.reply += event.text
        yield event.text
      } else if (event.type === 'tool_call') {
        if (executeFn) results.push(await this.executeTool(event.call, executeFn))
      } else {
        if (event.reason === 'content_filter') {
          throw new ModelBlockedError(event.raw?.stopReason ?? 'content_filter')
        }
        if (event.reason === 'max_tokens') {
          console.warn('[agent] response hit maxOutputTokens and was truncated')
          if (state.hasText) {
            state.reply += TRUNCATION_NOTICE
            yield TRUNCATION_NOTICE
          }
        }
        return {
          completed: { providerState: event.providerState, results },
          hadToolCalls: results.length > 0,
        }
      }
    }
    return undefined
  }

  private async executeTool(call: ToolCall, executeFn: FunctionExecutor): Promise<ToolResult> {
    const toolSpan = startObservation(
      `tool:${call.name}`,
      { input: toTraceValue(call.args) },
      { asType: 'tool' }
    )
    let result: Record<string, unknown>
    try {
      result = await executeFn(call.name, call.args)
    } catch (err) {
      toolSpan.update({ level: 'ERROR', statusMessage: errorMessage(err) }).end()
      throw err
    }
    toolSpan.update({ output: toTraceValue(result) }).end()
    return { callId: call.callId, name: call.name, result }
  }

  private async generateSuggestions(
    history: Message[],
    newMessage: string,
    reply: string,
    requestSignal: AbortSignal
  ): Promise<string[]> {
    const abort = new AbortController()
    const abortSuggestion = () => abort.abort()
    requestSignal.addEventListener('abort', abortSuggestion, { once: true })
    const timeout = setTimeout(abortSuggestion, SUGGESTION_TIMEOUT_MS)
    try {
      const value = await this.adapter.generateStructured({
        purpose: 'suggestions',
        system: SUGGESTION_SYSTEM_PROMPT,
        prompt: buildSuggestionPrompt(history, newMessage, reply),
        schema: SUGGESTION_SCHEMA,
        maxOutputTokens: SUGGESTION_MAX_OUTPUT_TOKENS,
        signal: abort.signal,
      })
      return parseSuggestions(value)
    } catch (err) {
      console.error('[agent] failed to generate suggestions:', err)
      return []
    } finally {
      clearTimeout(timeout)
      requestSignal.removeEventListener('abort', abortSuggestion)
    }
  }
}
