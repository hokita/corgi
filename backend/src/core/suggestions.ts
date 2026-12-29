import type { JsonSchema, StructuredRequest } from './model'
import type { Message } from '../providers/AIProvider'
import { SUGGESTION_SYSTEM_PROMPT, buildSuggestionPrompt } from '../prompts/suggestions'

export const SUGGESTION_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { suggestions: { type: 'array', items: { type: 'string' } } },
  required: ['suggestions'],
}

const SUGGESTION_MAX_OUTPUT_TOKENS = 128
export const SUGGESTION_TIMEOUT_MS = 5_000

export function suggestionDeadline(requestSignal?: AbortSignal): {
  signal: AbortSignal
  release: () => void
} {
  const abort = new AbortController()
  const abortSuggestion = () => abort.abort()
  requestSignal?.addEventListener('abort', abortSuggestion, { once: true })
  const timeout = setTimeout(abortSuggestion, SUGGESTION_TIMEOUT_MS)
  return {
    signal: abort.signal,
    release: () => {
      clearTimeout(timeout)
      requestSignal?.removeEventListener('abort', abortSuggestion)
    },
  }
}

const MAX_SUGGESTIONS = 4
const MAX_SUGGESTION_CHARACTERS = 80
const MAX_SUGGESTION_WORDS = 6

function suggestionItems(value: unknown): unknown[] {
  if (typeof value !== 'object' || value === null || !('suggestions' in value)) return []
  return Array.isArray(value.suggestions) ? value.suggestions : []
}

export function parseSuggestions(value: unknown): string[] {
  const seen = new Set<string>()
  return suggestionItems(value)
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

export function suggestionRequest(
  history: Message[],
  newMessage: string,
  reply: string
): StructuredRequest {
  return {
    purpose: 'suggestions',
    system: SUGGESTION_SYSTEM_PROMPT,
    prompt: buildSuggestionPrompt(history, newMessage, reply),
    schema: SUGGESTION_SCHEMA,
    maxOutputTokens: SUGGESTION_MAX_OUTPUT_TOKENS,
  }
}
