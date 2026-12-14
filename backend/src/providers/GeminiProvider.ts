import { GoogleGenAI } from '@google/genai'
import type { Content, GenerateContentResponse, Part, Tool, ToolConfig } from '@google/genai'
import { startObservation } from '@langfuse/tracing'
import type { AIProvider, Message, StreamItem, FunctionExecutor } from './AIProvider'
import { GEMINI_CHAT_MODEL, GEMINI_SUGGESTION_MODEL } from '../config/gemini'
import { toUsageDetails, errorMessage, toTraceValue } from '../config/langfuse'
import type { GeminiUsageMetadata } from '../config/langfuse'
import { CHAT_SYSTEM_PROMPT } from '../prompts/chat'
import { SUGGESTION_SYSTEM_PROMPT, buildSuggestionPrompt } from '../prompts/suggestions'
import { chatToolSpecs } from '../tools/registry'
import { RepetitionGuard } from '../core/repetitionGuard'

export interface GeminiProviderOptions {
  googleSearch?: boolean
}

function currentJstDatetime(): string {
  return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Tokyo' }).replace('T', ' ') + ' JST'
}

function toGeminiHistory(history: Message[]): Content[] {
  return history.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }))
}

const SERVER_SIDE_TOOL_CONFIG: ToolConfig = { includeServerSideToolInvocations: true }

const SUGGESTION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    suggestions: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['suggestions'],
}

const MAX_SUGGESTIONS = 4
const MAX_SUGGESTION_CHARACTERS = 80
const MAX_SUGGESTION_WORDS = 6
const SUGGESTION_MAX_OUTPUT_TOKENS = 128
const SUGGESTION_TIMEOUT_MS = 5_000

interface StreamState {
  hasText: boolean
  usageMetadata?: GeminiUsageMetadata
}

function visibleText(chunk: GenerateContentResponse): string {
  return (chunk.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
}

const BAD_FINISH_REASONS = ['SAFETY', 'RECITATION', 'LANGUAGE']

export const TRUNCATION_NOTICE = '\n\n*⚠️ Response truncated — output token limit reached.*'

export const REPETITION_NOTICE = '\n\n*⚠️ Response stopped — the model was repeating itself.*'

function assertChunkNotBlocked(chunk: GenerateContentResponse): void {
  const finishReason = chunk.candidates?.[0]?.finishReason
  if (finishReason && BAD_FINISH_REASONS.includes(finishReason)) {
    throw new Error(`Gemini response was blocked: finishReason ${finishReason}`)
  }
  if (chunk.promptFeedback?.blockReason) {
    throw new Error(`Gemini request was blocked: ${chunk.promptFeedback.blockReason}`)
  }
}

export class GeminiProvider implements AIProvider {
  private client: GoogleGenAI
  private googleSearch: boolean

  constructor(apiKey: string, options: GeminiProviderOptions = {}) {
    this.googleSearch = options.googleSearch ?? false
    this.client = new GoogleGenAI({ apiKey })
  }

  private async *emitTextFromStream(
    stream: AsyncIterable<GenerateContentResponse>,
    state: StreamState,
    hooks: {
      rawParts?: Part[]
      onFunctionCall?: (name: string, args: unknown) => Promise<void>
      abort?: () => void
    } = {}
  ): AsyncIterable<string> {
    let truncated = false
    const guard = new RepetitionGuard()
    for await (const chunk of stream) {
      assertChunkNotBlocked(chunk)
      if (chunk.candidates?.[0]?.finishReason === 'MAX_TOKENS') truncated = true
      if (chunk.usageMetadata) state.usageMetadata = chunk.usageMetadata
      if (hooks.rawParts) {
        for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
          hooks.rawParts.push(part)
        }
      }
      let hasFunctionCall = false
      for (const candidate of chunk.candidates ?? []) {
        for (const part of candidate.content?.parts ?? []) {
          if (!('functionCall' in part) || !part.functionCall) continue
          const { name, args } = part.functionCall
          if (hooks.onFunctionCall) {
            hasFunctionCall = true
            await hooks.onFunctionCall(name ?? '', args)
          }
        }
      }
      if (!hasFunctionCall) {
        const text = visibleText(chunk)
        if (text) {
          state.hasText = true
          if (guard.append(text)) {
            console.warn('[gemini] repetition loop detected; aborting the request')
            hooks.abort?.()
            yield REPETITION_NOTICE
            return
          }
          yield text
        }
      }
    }
    if (truncated) {
      console.warn('[gemini] response hit maxOutputTokens and was truncated')
      if (state.hasText) yield TRUNCATION_NOTICE
    }
  }

  async *chatStream(
    history: Message[],
    newMessage: string,
    executeFn: FunctionExecutor
  ): AsyncIterable<StreamItem> {
    const systemInstruction =
      `The current date and time is ${currentJstDatetime()}. ` + CHAT_SYSTEM_PROMPT
    const tools: Tool[] = [
      {
        functionDeclarations: chatToolSpecs.map((spec) => ({
          name: spec.name,
          description: spec.description,
          parametersJsonSchema: spec.inputSchema,
        })),
      },
    ]
    if (this.googleSearch) tools.push({ googleSearch: {} })
    const userTurn: Content = { role: 'user', parts: [{ text: newMessage }] }

    const state: StreamState = { hasText: false }
    const abort = new AbortController()
    const pendingFunctionResponses: Array<{ name: string; response: Record<string, unknown> }> = []
    let executedToolCall = false
    const rawModelParts: Part[] = []

    const generation = startObservation(
      'gemini-chat',
      {
        model: GEMINI_CHAT_MODEL,
        input: toTraceValue([...toGeminiHistory(history), userTurn]),
      },
      { asType: 'generation' }
    )
    let primaryText = ''
    let followUpText = ''
    try {
      const stream = await this.client.models.generateContentStream({
        model: GEMINI_CHAT_MODEL,
        contents: [...toGeminiHistory(history), userTurn],
        config: {
          systemInstruction,
          maxOutputTokens: 15000,
          tools,
          ...(this.googleSearch && { toolConfig: SERVER_SIDE_TOOL_CONFIG }),
          abortSignal: abort.signal,
        },
      })
      for await (const text of this.emitTextFromStream(stream, state, {
        rawParts: rawModelParts,
        abort: () => abort.abort(),
        onFunctionCall: async (name, args) => {
          executedToolCall = true
          const toolSpan = startObservation(
            `tool:${name}`,
            { input: toTraceValue(args) },
            { asType: 'tool' }
          )
          let response: Record<string, unknown>
          try {
            response = await executeFn(name, args)
          } catch (err) {
            toolSpan.update({ level: 'ERROR', statusMessage: errorMessage(err) }).end()
            throw err
          }
          toolSpan.update({ output: toTraceValue(response) }).end()
          pendingFunctionResponses.push({ name, response })
        },
      })) {
        primaryText += text
        yield text
      }
    } catch (err) {
      generation.update({ level: 'ERROR', statusMessage: errorMessage(err) }).end()
      throw err
    }
    generation
      .update({
        output: toTraceValue(primaryText),
        usageDetails: toUsageDetails(state.usageMetadata),
      })
      .end()

    if (executedToolCall && !state.hasText) {
      const manualHistory: Content[] = [
        ...toGeminiHistory(history),
        userTurn,
        { role: 'model', parts: rawModelParts },
        {
          role: 'user',
          parts: pendingFunctionResponses.map((r) => ({
            functionResponse: { name: r.name, response: r.response },
          })),
        },
      ]
      state.usageMetadata = undefined
      const followUpGeneration = startObservation(
        'gemini-chat-followup',
        { model: GEMINI_CHAT_MODEL, input: toTraceValue(manualHistory) },
        { asType: 'generation' }
      )
      try {
        const followUp = await this.client.models.generateContentStream({
          model: GEMINI_CHAT_MODEL,
          contents: manualHistory,
          config: {
            systemInstruction,
            maxOutputTokens: 15000,
            tools,
            toolConfig: SERVER_SIDE_TOOL_CONFIG,
            abortSignal: abort.signal,
          },
        })
        for await (const text of this.emitTextFromStream(followUp, state, {
          abort: () => abort.abort(),
        })) {
          followUpText += text
          yield text
        }
      } catch (err) {
        followUpGeneration.update({ level: 'ERROR', statusMessage: errorMessage(err) }).end()
        throw err
      }
      followUpGeneration
        .update({
          output: toTraceValue(followUpText),
          usageDetails: toUsageDetails(state.usageMetadata),
        })
        .end()
    }

    const reply = primaryText + followUpText
    if (reply.trim()) {
      const suggestions = await this.generateSuggestions(history, newMessage, reply, abort.signal)
      if (suggestions.length > 0) {
        yield { type: 'suggestions', items: suggestions }
      }
    }
  }

  private async generateSuggestions(
    history: Message[],
    newMessage: string,
    assistantReply: string,
    requestSignal: AbortSignal
  ): Promise<string[]> {
    const prompt = buildSuggestionPrompt(history, newMessage, assistantReply)
    const generation = startObservation(
      'gemini-suggestions',
      { model: GEMINI_SUGGESTION_MODEL, input: toTraceValue(prompt) },
      { asType: 'generation' }
    )
    const abort = new AbortController()
    const abortSuggestion = () => abort.abort()
    requestSignal.addEventListener('abort', abortSuggestion, { once: true })
    if (requestSignal.aborted) abortSuggestion()
    const timeout = setTimeout(abortSuggestion, SUGGESTION_TIMEOUT_MS)
    try {
      const result = await this.client.models.generateContent({
        model: GEMINI_SUGGESTION_MODEL,
        contents: prompt,
        config: {
          systemInstruction: SUGGESTION_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseJsonSchema: SUGGESTION_RESPONSE_SCHEMA,
          maxOutputTokens: SUGGESTION_MAX_OUTPUT_TOKENS,
          abortSignal: abort.signal,
        },
      })
      const items = parseSuggestions(result.text ?? '')
      generation
        .update({
          output: toTraceValue(items),
          usageDetails: toUsageDetails(result.usageMetadata),
        })
        .end()
      return items
    } catch (err) {
      console.error('[gemini] failed to generate suggestions:', err)
      generation.update({ level: 'ERROR', statusMessage: errorMessage(err) }).end()
      return []
    } finally {
      clearTimeout(timeout)
      requestSignal.removeEventListener('abort', abortSuggestion)
    }
  }
}

function parseSuggestions(raw: string): string[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  const items = (parsed as { suggestions?: unknown }).suggestions
  if (!Array.isArray(items)) return []
  const seen = new Set<string>()
  return items
    .filter((s): s is string => typeof s === 'string')
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length > 0 &&
        s.length <= MAX_SUGGESTION_CHARACTERS &&
        s.split(/\s+/).length <= MAX_SUGGESTION_WORDS
    )
    .filter((s) => {
      const key = s.toLocaleLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, MAX_SUGGESTIONS)
}
