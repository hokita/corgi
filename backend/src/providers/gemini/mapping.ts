import type { GenerateContentResponseUsageMetadata } from '@google/genai'
import type { StopReason, Usage } from '../../core/model'

const BLOCKED_FINISH_REASONS = ['SAFETY', 'RECITATION', 'LANGUAGE']

export function isBlockedFinishReason(raw: string | undefined): boolean {
  return raw !== undefined && BLOCKED_FINISH_REASONS.includes(raw)
}

export function mapFinishReason(raw: string | undefined, hadToolCalls: boolean): StopReason {
  if (raw === 'MAX_TOKENS') return 'max_tokens'
  if (isBlockedFinishReason(raw)) return 'content_filter'
  if (raw === undefined || raw === 'STOP') return hadToolCalls ? 'tool_calls' : 'complete'
  return 'other'
}

export function mapUsage(usage: GenerateContentResponseUsageMetadata): Usage {
  return {
    ...(usage.promptTokenCount !== undefined && { input: usage.promptTokenCount }),
    ...(usage.candidatesTokenCount !== undefined && { output: usage.candidatesTokenCount }),
    ...(usage.thoughtsTokenCount !== undefined && { reasoning: usage.thoughtsTokenCount }),
    ...(usage.totalTokenCount !== undefined && { total: usage.totalTokenCount }),
  }
}
