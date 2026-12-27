import { GoogleGenAI } from '@google/genai'
import type {
  Content,
  GenerateContentResponse,
  GroundingMetadata,
  Part,
  Tool,
  ToolConfig,
} from '@google/genai'
import { startObservation } from '@langfuse/tracing'
import type {
  Citation,
  CompletedStep,
  ModelAdapter,
  ProviderState,
  StepEvent,
  StepRequest,
  StopReason,
  StructuredRequest,
  Usage,
} from '../../core/model'
import { errorMessage, toTraceValue, toUsageDetails } from '../../config/langfuse'
import {
  GEMINI_API_VERSION,
  GEMINI_CHAT_MODEL,
  GEMINI_SUGGESTION_MODEL,
  GEMINI_TITLE_MODEL,
} from './config'
import { isBlockedFinishReason, mapFinishReason, mapUsage } from './mapping'

const ADAPTER_NAME = 'gemini'

const SERVER_SIDE_TOOL_CONFIG: ToolConfig = { includeServerSideToolInvocations: true }

interface GeminiStepState {
  modelContent: Content
  nativeCallIds: string[]
  searched: boolean
}

function isGeminiStepState(data: unknown): data is GeminiStepState {
  return typeof data === 'object' && data !== null && 'modelContent' in data
}

function stepState(state: ProviderState): GeminiStepState {
  if (state.adapter !== ADAPTER_NAME || !isGeminiStepState(state.data)) {
    throw new Error(`Gemini adapter received provider state from "${state.adapter}"`)
  }
  return state.data
}

function functionResponses(step: CompletedStep): Content {
  const nativeIds = new Set(stepState(step.providerState).nativeCallIds)
  return {
    role: 'user',
    parts: step.results.map((r) => ({
      functionResponse: {
        ...(nativeIds.has(r.callId) && { id: r.callId }),
        name: r.name,
        response: r.result,
      },
    })),
  }
}

function buildContents(req: StepRequest): Content[] {
  return [
    ...req.history.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: req.userMessage }] },
    ...req.previousSteps.flatMap((step) => [
      stepState(step.providerState).modelContent,
      functionResponses(step),
    ]),
  ]
}

function buildTools(req: StepRequest): Tool[] {
  const tools: Tool[] = [
    {
      functionDeclarations: req.tools.map((spec) => ({
        name: spec.name,
        description: spec.description,
        parametersJsonSchema: spec.inputSchema,
      })),
    },
  ]
  if (req.builtinTools.includes('web_search')) tools.push({ googleSearch: {} })
  return tools
}

function chunkParts(chunk: GenerateContentResponse): Part[] {
  return chunk.candidates?.[0]?.content?.parts ?? []
}

function visibleText(parts: Part[]): string {
  return parts
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
}

function thoughtText(parts: Part[]): string {
  return parts
    .filter((p) => p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
}

function citationsFrom(grounding: GroundingMetadata | undefined): StepEvent | undefined {
  if (!grounding) return undefined
  const sources = (grounding.groundingChunks ?? []).flatMap((c): Citation[] =>
    c.web?.uri
      ? [
          {
            title: c.web.title ?? c.web.domain ?? c.web.uri,
            url: c.web.uri,
            ...(c.web.domain && { domain: c.web.domain }),
          },
        ]
      : []
  )
  const queries = grounding.webSearchQueries ?? []
  if (sources.length === 0 && queries.length === 0) return undefined
  const html = grounding.searchEntryPoint?.renderedContent
  return {
    type: 'citations',
    ...(queries.length > 0 && { queries }),
    sources,
    ...(html && { attribution: { provider: 'google', html } }),
  }
}

function blockReason(chunk: GenerateContentResponse): string | undefined {
  const finishReason = chunk.candidates?.[0]?.finishReason
  if (isBlockedFinishReason(finishReason)) return finishReason
  return chunk.promptFeedback?.blockReason
}

const WEB_SEARCH_TOOL_TYPE = 'GOOGLE_SEARCH_WEB'

function webSearchEvents(parts: Part[]): StepEvent[] {
  return parts.flatMap((p): StepEvent[] => {
    if (p.toolCall?.toolType === WEB_SEARCH_TOOL_TYPE && p.toolCall.id) {
      return [{ type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: p.toolCall.id }]
    }
    if (p.toolResponse?.toolType === WEB_SEARCH_TOOL_TYPE && p.toolResponse.id) {
      return [{ type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: p.toolResponse.id }]
    }
    return []
  })
}

function groundedSearch(chunk: GenerateContentResponse): boolean {
  return (chunk.candidates?.[0]?.groundingMetadata?.webSearchQueries?.length ?? 0) > 0
}

function structuredModel(purpose: StructuredRequest['purpose']): string {
  return purpose === 'title' ? GEMINI_TITLE_MODEL : GEMINI_SUGGESTION_MODEL
}

export class GeminiAdapter implements ModelAdapter {
  readonly name = ADAPTER_NAME
  private readonly client: GoogleGenAI

  constructor(apiKey: string) {
    this.client = new GoogleGenAI({ apiKey, apiVersion: GEMINI_API_VERSION })
  }

  async *streamStep(req: StepRequest): AsyncIterable<StepEvent> {
    const stepIndex = req.previousSteps.length
    const contents = buildContents(req)
    const webSearch = req.builtinTools.includes('web_search')
    const generation = startObservation(
      'model-step',
      {
        model: GEMINI_CHAT_MODEL,
        input: toTraceValue(contents),
        metadata: { provider: ADAPTER_NAME },
      },
      { asType: 'generation' }
    )
    const modelParts: Part[] = []
    const nativeCallIds: string[] = []
    let output = ''
    let usage: Usage | undefined
    let lastFinishReason: string | undefined
    let callCount = 0
    let searchReported = false
    const searchedEarlier = req.previousSteps.some((step) => stepState(step.providerState).searched)
    let grounding: GroundingMetadata | undefined
    let failure: string | undefined

    const end = (reason: StopReason, stopReason?: string): StepEvent => ({
      type: 'step.end',
      reason,
      ...(usage && { usage }),
      providerState: {
        adapter: ADAPTER_NAME,
        data: {
          modelContent: { role: 'model', parts: modelParts },
          nativeCallIds,
          searched: searchReported || searchedEarlier,
        },
      },
      ...(stopReason && { raw: { stopReason } }),
    })

    try {
      const stream = await this.client.models.generateContentStream({
        model: GEMINI_CHAT_MODEL,
        contents,
        config: {
          systemInstruction: req.system,
          maxOutputTokens: req.maxOutputTokens,
          tools: buildTools(req),
          ...(webSearch && { toolConfig: SERVER_SIDE_TOOL_CONFIG }),
          ...(req.reasoning?.summaries && { thinkingConfig: { includeThoughts: true } }),
          abortSignal: req.signal,
        },
      })
      let truncated = false
      for await (const chunk of stream) {
        const blocked = blockReason(chunk)
        if (blocked) {
          failure = `Model response was blocked: ${blocked}`
          yield end('content_filter', blocked)
          return
        }
        const finishReason = chunk.candidates?.[0]?.finishReason
        if (finishReason) lastFinishReason = finishReason
        if (finishReason === 'MAX_TOKENS') truncated = true
        if (chunk.usageMetadata) usage = mapUsage(chunk.usageMetadata)
        const parts = chunkParts(chunk)
        modelParts.push(...parts)
        grounding = chunk.candidates?.[0]?.groundingMetadata ?? grounding
        const thought = req.reasoning?.summaries ? thoughtText(parts) : ''
        if (thought) yield { type: 'reasoning.delta', text: thought }
        const searches = webSearchEvents(parts)
        if (searches.length > 0) searchReported = true
        yield* searches
        if (!searchReported && !searchedEarlier && groundedSearch(chunk)) {
          searchReported = true
          const callId = `web_search-${stepIndex}`
          yield { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId }
          yield { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId }
        }
        const calls = parts.flatMap((p) => (p.functionCall ? [p.functionCall] : []))
        for (const call of calls) {
          const name = call.name ?? ''
          const callId = call.id ?? `${name}-${stepIndex}-${callCount}`
          if (call.id) nativeCallIds.push(call.id)
          callCount++
          yield { type: 'tool_call', call: { callId, name, args: call.args ?? {} } }
        }
        if (calls.length > 0 && stepIndex === 0) continue
        const text = visibleText(parts)
        if (text) {
          output += text
          yield { type: 'text.delta', text }
        }
      }
      const citations = citationsFrom(grounding)
      if (citations) yield citations
      const reason = truncated ? 'max_tokens' : mapFinishReason(lastFinishReason, callCount > 0)
      yield end(reason, truncated ? 'MAX_TOKENS' : lastFinishReason)
    } catch (err) {
      failure = errorMessage(err)
      throw err
    } finally {
      if (failure) {
        generation.update({ level: 'ERROR', statusMessage: failure }).end()
      } else {
        generation
          .update({ output: toTraceValue(output), usageDetails: toUsageDetails(usage) })
          .end()
      }
    }
  }

  async generateStructured(req: StructuredRequest): Promise<unknown> {
    const model = structuredModel(req.purpose)
    const generation = startObservation(
      req.purpose,
      { model, input: toTraceValue(req.prompt), metadata: { provider: ADAPTER_NAME } },
      { asType: 'generation' }
    )
    try {
      const result = await this.client.models.generateContent({
        model,
        contents: req.prompt,
        config: {
          ...(req.system && { systemInstruction: req.system }),
          responseMimeType: 'application/json',
          responseJsonSchema: req.schema,
          ...(req.maxOutputTokens && { maxOutputTokens: req.maxOutputTokens }),
          ...(req.signal && { abortSignal: req.signal }),
        },
      })
      const usage = result.usageMetadata && mapUsage(result.usageMetadata)
      req.onUsage?.(usage)
      const value: unknown = JSON.parse(result.text ?? '')
      generation.update({ output: toTraceValue(value), usageDetails: toUsageDetails(usage) }).end()
      return value
    } catch (err) {
      generation.update({ level: 'ERROR', statusMessage: errorMessage(err) }).end()
      throw err
    }
  }
}
