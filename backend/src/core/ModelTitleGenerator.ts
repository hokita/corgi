import { log } from '../log'
import { startActiveObservation } from '@langfuse/tracing'
import type { TitleGenerator } from '../providers/AIProvider'
import { errorMessage, toTraceValue } from '../config/langfuse'
import type { JsonSchema, ModelAdapter, StructuredRequest } from './model'
import { fallbackTitle } from './fallbackTitle'

const TITLE_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { title: { type: 'string' } },
  required: ['title'],
}

function titlePrompt(message: string): string {
  return (
    `Generate a short title (max 50 characters, no quotes, no punctuation at end) ` +
    `for a conversation that starts with this message: "${message}"\n` +
    `Return only the title, nothing else.`
  )
}

export function titleRequest(message: string): StructuredRequest {
  return { purpose: 'title', prompt: titlePrompt(message), schema: TITLE_SCHEMA }
}

export function titleOf(value: unknown): string {
  if (typeof value !== 'object' || value === null || !('title' in value)) return ''
  return typeof value.title === 'string' ? value.title : ''
}

export class ModelTitleGenerator implements TitleGenerator {
  constructor(private readonly adapter: ModelAdapter) {}

  generateTitle(message: string): Promise<string> {
    return startActiveObservation('generate-title', async (span) => {
      span.update({ input: toTraceValue(message) })
      try {
        const value = await this.adapter.generateStructured(titleRequest(message))
        const title = titleOf(value).trim().slice(0, 50) || fallbackTitle(message)
        span.update({ output: toTraceValue(title) })
        return title
      } catch (err) {
        log.error('title.generation_failed', { error: err })
        const fallback = fallbackTitle(message)
        span.update({
          output: toTraceValue(fallback),
          level: 'ERROR',
          statusMessage: errorMessage(err),
        })
        return fallback
      }
    })
  }
}
