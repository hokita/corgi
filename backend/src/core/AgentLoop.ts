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
import type { RenderContext } from './renderTools'
import { BlockExtractor, NearMissDetector } from './blockExtractor'
import type { BlockEvent } from './blockExtractor'
import { failedBlock, failureDetails, renderBlock, renderHeld } from './blockRenderer'
import type { BlockResult, HeldBlock } from './blockRenderer'
import type { OutputFormat } from '../ui/formats/types'
import type { OutputMode } from '../ui/outputMode'
import { uiFallbackText } from './parts'
import { inlineText } from './streamParts'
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
  formats?: Partial<Record<Exclude<OutputMode, 'tools'>, OutputFormat>>
}

const UI_BLOCK_ACTIVITY = 'ui_block'

interface TextModeState {
  format: OutputFormat
  render: RenderSession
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
  format?: OutputFormat
  textMode?: TextModeState
  blockCount: number
}

interface StepStream {
  state: TurnState
  abort: AbortController
  guard: RepetitionGuard
  activities: ActivityTracker
  openBlock?: string
  nearMiss?: NearMissDetector
  held: { block: HeldBlock; activity?: string; first: BlockResult }[]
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

function renderContext(state: TurnState): RenderContext {
  return {
    hasData: state.userWroteNumbers || state.searched || state.fetchedData,
    studyMaterial: state.fetchedMistakes || state.pastedMaterial,
  }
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
    const mode = turn?.outputMode ?? 'tools'
    const format = this.textFormat(mode)
    const metrics = new TurnMetrics(turn?.requestedMode ?? mode, format ? mode : 'tools')
    try {
      yield* this.runTurn(history, newMessage, executeFn, abort, metrics, format, turn)
    } catch (err) {
      if (!signal?.aborted) throw err
    } finally {
      signal?.removeEventListener('abort', cancel)
      console.info(metrics.line())
      for (const line of metrics.failureLines()) console.info(line)
      if (metrics.decodeErrors.length > 0) turn?.onDecodeErrors?.(metrics.decodeErrors)
    }
  }

  private async *runTurn(
    history: Message[],
    newMessage: string,
    executeFn: FunctionExecutor,
    abort: AbortController,
    metrics: TurnMetrics,
    format: OutputFormat | undefined,
    turn: TurnOptions | undefined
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
      format,
      blockCount: 0,
    }
    const formatPrompt = format ? '\n\n' + format.prompt(this.options.uiComponents ?? []) : ''
    const baseRequest: StepRequest = {
      system:
        `The current date and time is ${currentJstDatetime()}. ` +
        CHAT_SYSTEM_PROMPT +
        formatPrompt,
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
      abort.signal,
      turn
    )
    if (suggestions.length > 0) yield { type: 'suggestions', items: suggestions }
  }

  effectiveMode(mode: OutputMode): OutputMode {
    return this.textFormat(mode) ? mode : 'tools'
  }

  private textFormat(mode: OutputMode): OutputFormat | undefined {
    if (mode === 'tools' || this.options.maxSteps === undefined) return undefined
    if (!this.options.uiComponents?.length) return undefined
    return this.options.formats?.[mode]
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
    if (state.format) state.textMode = { format: state.format, render }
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
              tools: [...baseRequest.tools, ...(state.textMode ? [] : render.tools)],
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
      const outcome = render.handle(call, renderContext(state))
      results.set(call.callId, { callId: call.callId, name: call.name, result: outcome.result })
      state.metrics.toolRender(outcome.result.ok === true)
      if (outcome.overflow) state.metrics.overflow()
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
    const results: ToolResult[] = []
    const calls: ToolCall[] = []
    const notice = (kind: 'truncated' | 'repetition'): StreamItem =>
      this.notice(state, kind, NOTICE_TEXT[kind])
    const extractor = state.textMode ? new BlockExtractor(state.textMode.format.fence) : undefined
    const stream: StepStream = {
      state,
      abort,
      guard: new RepetitionGuard(),
      activities: new ActivityTracker(),
      ...(state.textMode && { nearMiss: new NearMissDetector(state.textMode.format.fence) }),
      held: [],
    }
    state.metrics.stepStarted()
    try {
      for await (const event of this.adapter.streamStep(request)) {
        if (abort.signal.aborted) {
          yield* this.finishBlocks(extractor, stream)
          return undefined
        }
        if (event.type === 'text.delta') {
          if (!event.text) continue
          const textEvents: BlockEvent[] = extractor
            ? extractor.push(event.text)
            : [{ type: 'text', text: event.text }]
          if (yield* this.emitBlockEvents(textEvents, stream)) {
            yield* this.settleHeld(stream)
            return undefined
          }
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
          if (yield* this.finishBlocks(extractor, stream)) return undefined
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
    } catch (err) {
      if (abort.signal.aborted) yield* this.finishBlocks(extractor, stream)
      throw err
    }
    yield* this.finishBlocks(extractor, stream)
    return undefined
  }

  private *finishBlocks(
    extractor: BlockExtractor | undefined,
    stream: StepStream
  ): Generator<StreamItem, boolean> {
    if (!extractor) return false
    const stopped = yield* this.emitBlockEvents(extractor.end(), stream)
    yield* this.settleHeld(stream)
    stream.state.metrics.nearMiss(stream.nearMiss?.end() ?? 0)
    return stopped
  }

  private *settleHeld(stream: StepStream): Generator<StreamItem> {
    const { state } = stream
    for (const { block, activity, first } of stream.held.splice(0)) {
      if (!state.textMode) break
      const { format, render } = state.textMode
      const settled = renderHeld(block, format, render, renderContext(state))
      yield* this.emitResultItems(settled.items, state)
      const failures = [...first.failures, ...settled.failures]
      state.metrics.decoded(settled.decodeErrors)
      state.metrics.block({
        rendered: first.rendered + settled.rendered,
        failures,
        details: [...failureDetails(first), ...failureDetails(settled)],
        overflow: first.overflow + settled.overflow,
        componentFailures: settled.componentFailures,
      })
      const ended =
        activity && stream.activities.end(activity, failures.length > 0 ? 'error' : 'done')
      if (ended) yield ended
    }
  }

  private *emitResultItems(items: StreamItem[], state: TurnState): Generator<StreamItem> {
    for (const item of items) {
      state.reply += inlineText(item) ?? ''
      if (typeof item !== 'string' && item.type === 'ui') state.metrics.firstUi()
      yield item
    }
  }

  private *emitBlockEvents(
    events: BlockEvent[],
    stream: StepStream
  ): Generator<StreamItem, boolean> {
    const { state } = stream
    for (const event of events) {
      if (event.type === 'text') {
        state.hasText = true
        if (stream.guard.append(event.text)) {
          console.warn('[agent] repetition loop detected; aborting the request')
          state.stopped = true
          stream.abort.abort()
          yield this.notice(state, 'repetition', NOTICE_TEXT.repetition)
          return true
        }
        state.reply += event.text
        state.metrics.firstText()
        state.metrics.nearMiss(stream.nearMiss?.push(event.text) ?? 0)
        yield event.text
      } else if (event.type === 'block.open') {
        stream.openBlock = `ui-block-${++state.blockCount}`
        const started = stream.activities.start(stream.openBlock, UI_BLOCK_ACTIVITY)
        if (started) yield started
      } else if (state.textMode) {
        const { format, render } = state.textMode
        const result =
          event.type === 'block'
            ? renderBlock(event.source, format, render, renderContext(state), true)
            : failedBlock(event.source, format, event.reason)
        yield* this.emitResultItems(result.items, state)
        state.metrics.decoded(result.decodeErrors)
        if (result.held) {
          stream.held.push({ block: result.held, activity: stream.openBlock, first: result })
          stream.openBlock = undefined
          continue
        }
        state.metrics.block(result)
        const ended =
          stream.openBlock &&
          stream.activities.end(stream.openBlock, result.failures.length > 0 ? 'error' : 'done')
        stream.openBlock = undefined
        if (ended) yield ended
      }
    }
    return false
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
    requestSignal: AbortSignal,
    turn: TurnOptions | undefined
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
        ...(turn?.onSuggestionUsage && { onUsage: turn.onSuggestionUsage }),
      })
      return parseSuggestions(value)
    } catch (err) {
      console.error('[agent] failed to generate suggestions:', err)
      turn?.onSuggestionError?.(err)
      return []
    } finally {
      clearTimeout(timeout)
      requestSignal.removeEventListener('abort', abortSuggestion)
    }
  }
}
