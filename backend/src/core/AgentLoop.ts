import { startObservation } from '@langfuse/tracing'
import type {
  AIProvider,
  FunctionExecutor,
  Message,
  StreamItem,
  TurnOptions,
  UiComponent,
} from '../providers/AIProvider'
import { errorMessage, toTraceValue } from '../config/langfuse'
import { CHAT_SYSTEM_PROMPT } from '../prompts/chat'
import { SUGGESTION_SYSTEM_PROMPT, buildSuggestionPrompt } from '../prompts/suggestions'
import { chatToolSpecs, isDataTool } from '../tools/registry'
import { ModelBlockedError } from './model'
import type { CompletedStep, ModelAdapter, StepRequest, ToolCall, ToolResult } from './model'
import { RepetitionGuard } from './repetitionGuard'
import { cleanSources } from './sources'
import { DEFAULT_TOOL_TIMEOUT_MS, DEFAULT_TURN_DEADLINE_MS } from './limits'
import { ActivityTracker } from './activities'
import { TurnMetrics } from './turnMetrics'
import { RenderSession } from './renderTools'
import { uiFallbackText } from './parts'
import { NOTICE_TEXT, deadlineNotice, inlineNotice, stepLimitNotice } from './notices'
import type { NoticeKind } from './notices'
import {
  SUGGESTION_MAX_OUTPUT_TOKENS,
  SUGGESTION_SCHEMA,
  SUGGESTION_TIMEOUT_MS,
  parseSuggestions,
} from './suggestions'

const MAX_OUTPUT_TOKENS = 15000

export interface AgentLoopOptions {
  webSearch: boolean
  reasoning?: boolean
  maxSteps?: number
  turnDeadlineMs?: number
  toolTimeoutMs?: number
  uiComponents?: UiComponent[]
}

const TOOL_TIMEOUT_RESULT = { error: 'Tool timed out' }

interface TurnState {
  reply: string
  hasText: boolean
  stopped: boolean
  deadlineHit: boolean
  userWroteNumbers: boolean
  searched: boolean
  fetchedData: boolean
  fetchedMistakes: boolean
  pastedMaterial: boolean
  metrics: TurnMetrics
}

const DIGIT = /\d/
const MIN_PASTED_CHARS = 200
const MISTAKES_TOOL = 'get_english_mistakes'

function userWroteNumbers(history: Message[], newMessage: string): boolean {
  return DIGIT.test(newMessage) || history.some((m) => m.role === 'user' && DIGIT.test(m.content))
}

type ToolMode = 'inline' | 'collect' | 'ignore'

interface StepOutcome {
  completed: CompletedStep
  calls: ToolCall[]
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
    signal?: AbortSignal,
    turn?: TurnOptions
  ): AsyncIterable<StreamItem> {
    if (signal?.aborted) return
    const abort = new AbortController()
    const cancel = () => abort.abort()
    signal?.addEventListener('abort', cancel, { once: true })
    const metrics = new TurnMetrics(turn?.outputMode ?? 'tools')
    try {
      yield* this.runTurn(history, newMessage, executeFn, abort, metrics)
    } catch (err) {
      if (!signal?.aborted) throw err
    } finally {
      signal?.removeEventListener('abort', cancel)
      console.info(metrics.line())
    }
  }

  private async *runTurn(
    history: Message[],
    newMessage: string,
    executeFn: FunctionExecutor,
    abort: AbortController,
    metrics: TurnMetrics
  ): AsyncIterable<StreamItem> {
    const state: TurnState = {
      reply: '',
      hasText: false,
      stopped: false,
      deadlineHit: false,
      userWroteNumbers: userWroteNumbers(history, newMessage),
      searched: false,
      fetchedData: false,
      fetchedMistakes: false,
      pastedMaterial: newMessage.length >= MIN_PASTED_CHARS,
      metrics,
    }
    const baseRequest: StepRequest = {
      system: `The current date and time is ${currentJstDatetime()}. ` + CHAT_SYSTEM_PROMPT,
      history,
      userMessage: newMessage,
      previousSteps: [],
      tools: chatToolSpecs,
      builtinTools: this.options.webSearch ? ['web_search'] : [],
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      reasoning: { summaries: this.options.reasoning ?? false },
      signal: abort.signal,
    }

    if (this.options.maxSteps === undefined) {
      yield* this.runTwoPass(baseRequest, executeFn, state, abort)
    } else {
      yield* this.runSteps(baseRequest, executeFn, state, abort, this.options.maxSteps)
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

  private async *runTwoPass(
    baseRequest: StepRequest,
    executeFn: FunctionExecutor,
    state: TurnState,
    abort: AbortController
  ): AsyncGenerator<StreamItem> {
    const tools = new ActivityTracker()
    const first = yield* this.runStep(
      baseRequest,
      'inline',
      executeFn,
      state,
      abort,
      tools,
      new ActivityTracker()
    )
    if (first?.hadToolCalls && !state.hasText && !state.stopped) {
      yield* this.runStep(
        { ...baseRequest, previousSteps: [first.completed] },
        'ignore',
        executeFn,
        state,
        abort,
        tools,
        new ActivityTracker()
      )
    }
  }

  private async *runSteps(
    baseRequest: StepRequest,
    executeFn: FunctionExecutor,
    state: TurnState,
    abort: AbortController,
    maxSteps: number
  ): AsyncGenerator<StreamItem> {
    const deadlineMs = this.options.turnDeadlineMs ?? DEFAULT_TURN_DEADLINE_MS
    const deadline = setTimeout(() => {
      state.deadlineHit = true
      abort.abort()
    }, deadlineMs)
    const previousSteps: CompletedStep[] = []
    const render = new RenderSession(this.options.uiComponents ?? [])
    let tools = new ActivityTracker()
    let builtins = new ActivityTracker()
    try {
      for (let step = 1; step <= maxSteps; step++) {
        tools = new ActivityTracker()
        builtins = new ActivityTracker()
        let outcome: StepOutcome | undefined
        try {
          outcome = yield* this.runStep(
            {
              ...baseRequest,
              previousSteps: [...previousSteps],
              tools: [...baseRequest.tools, ...render.tools],
            },
            'collect',
            executeFn,
            state,
            abort,
            tools,
            builtins
          )
        } catch (err) {
          if (!abort.signal.aborted) throw err
        }
        if (!outcome || state.stopped || abort.signal.aborted || outcome.calls.length === 0) break
        const rendered = yield* this.renderCalls(outcome.calls, render, state)
        if (step === maxSteps) {
          for (const call of outcome.calls) {
            const ended = tools.end(call.callId, 'error')
            if (ended) yield ended
          }
          yield this.notice(state, 'step_limit', stepLimitNotice(maxSteps))
          break
        }
        const pending = outcome.calls.filter((call) => !rendered.has(call.callId))
        const executed = await this.runTools(pending, executeFn, abort.signal)
        if (!executed) break
        for (const r of executed) {
          const ended = tools.end(r.callId, 'error' in r.result ? 'error' : 'done')
          if (ended) yield ended
          rendered.set(r.callId, r)
          if (isDataTool(r.name) && !('error' in r.result)) state.fetchedData = true
          if (r.name === MISTAKES_TOOL && !('error' in r.result)) state.fetchedMistakes = true
        }
        const results = outcome.calls.flatMap((call) => rendered.get(call.callId) ?? [])
        previousSteps.push({ providerState: outcome.completed.providerState, results })
      }
    } finally {
      clearTimeout(deadline)
    }
    if (abort.signal.aborted) {
      yield* tools.endAll('error')
      yield* builtins.endAll('error')
    }
    if (state.deadlineHit) yield this.notice(state, 'deadline', deadlineNotice(deadlineMs))
  }

  private *renderCalls(
    calls: ToolCall[],
    render: RenderSession,
    state: TurnState
  ): Generator<StreamItem, Map<string, ToolResult>> {
    const results = new Map<string, ToolResult>()
    for (const call of calls) {
      if (!render.handles(call.name)) continue
      const outcome = render.handle(call, {
        hasData: state.userWroteNumbers || state.searched || state.fetchedData,
        studyMaterial: state.fetchedMistakes || state.pastedMaterial,
      })
      results.set(call.callId, { callId: call.callId, name: call.name, result: outcome.result })
      state.metrics.toolRender(outcome.item !== undefined)
      if (outcome.item) {
        state.metrics.firstUi()
        state.reply += uiFallbackText(outcome.item.fallbackText)
        yield outcome.item
      } else if (outcome.fallbackText) {
        const fallback = uiFallbackText(outcome.fallbackText)
        state.reply += fallback
        yield fallback
      }
    }
    return results
  }

  private notice(state: TurnState, kind: NoticeKind, text: string): StreamItem {
    state.reply += inlineNotice(text)
    return { type: 'notice', kind, text }
  }

  private async runTools(
    calls: ToolCall[],
    executeFn: FunctionExecutor,
    signal: AbortSignal
  ): Promise<ToolResult[] | undefined> {
    const timeoutMs = this.options.toolTimeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS
    const all = Promise.all(calls.map((call) => this.runToolSafely(call, executeFn, timeoutMs)))
    const aborted = new Promise<undefined>((resolve) => {
      if (signal.aborted) resolve(undefined)
      signal.addEventListener('abort', () => resolve(undefined), { once: true })
    })
    return Promise.race([all, aborted])
  }

  private async runToolSafely(
    call: ToolCall,
    executeFn: FunctionExecutor,
    timeoutMs: number
  ): Promise<ToolResult> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<ToolResult>((resolve) => {
      timer = setTimeout(
        () => resolve({ callId: call.callId, name: call.name, result: TOOL_TIMEOUT_RESULT }),
        timeoutMs
      )
    })
    const run = this.executeTool(call, executeFn).catch(
      (err): ToolResult => ({
        callId: call.callId,
        name: call.name,
        result: { error: errorMessage(err) },
      })
    )
    try {
      return await Promise.race([run, timedOut])
    } finally {
      clearTimeout(timer)
    }
  }

  private async *runStep(
    request: StepRequest,
    mode: ToolMode,
    executeFn: FunctionExecutor,
    state: TurnState,
    abort: AbortController,
    tools: ActivityTracker,
    builtins: ActivityTracker
  ): AsyncGenerator<StreamItem, StepOutcome | undefined> {
    const guard = new RepetitionGuard()
    const results: ToolResult[] = []
    const calls: ToolCall[] = []
    const notice = (kind: 'truncated' | 'repetition'): StreamItem =>
      this.notice(state, kind, NOTICE_TEXT[kind])
    for await (const event of this.adapter.streamStep(request)) {
      if (abort.signal.aborted) return undefined
      if (event.type === 'text.delta') {
        if (!event.text) continue
        state.hasText = true
        if (guard.append(event.text)) {
          console.warn('[agent] repetition loop detected; aborting the request')
          state.stopped = true
          abort.abort()
          yield notice('repetition')
          return undefined
        }
        state.reply += event.text
        state.metrics.firstText()
        yield event.text
      } else if (event.type === 'tool_call') {
        if (mode === 'ignore') continue
        const started = tools.start(event.call.callId, event.call.name)
        if (started) yield started
        if (mode === 'collect') {
          calls.push(event.call)
          continue
        }
        const result = await this.executeTool(event.call, executeFn)
        results.push(result)
        const ended = tools.end(event.call.callId, 'error' in result.result ? 'error' : 'done')
        if (ended) yield ended
      } else if (event.type === 'reasoning.delta') {
        if (event.text) yield { type: 'reasoning', text: event.text }
      } else if (event.type === 'citations') {
        state.searched = true
        const sources = cleanSources(event.sources)
        const queries = event.queries ?? []
        if (sources.length === 0 && queries.length === 0) continue
        yield {
          type: 'sources',
          ...(queries.length > 0 && { queries }),
          sources,
          ...(event.attribution && { attribution: event.attribution }),
        }
      } else if (event.type === 'builtin_tool') {
        state.searched = true
        const item =
          event.phase === 'start'
            ? builtins.start(event.callId, event.tool)
            : builtins.end(event.callId, 'done')
        if (item) yield item
      } else {
        state.metrics.step(event.usage)
        yield* builtins.endAll()
        if (event.reason === 'content_filter') {
          throw new ModelBlockedError(event.raw?.stopReason ?? 'content_filter')
        }
        if (event.reason === 'max_tokens') {
          console.warn('[agent] response hit maxOutputTokens and was truncated')
          if (state.hasText) yield notice('truncated')
        }
        return {
          completed: { providerState: event.providerState, results },
          calls,
          hadToolCalls: results.length > 0 || calls.length > 0,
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
