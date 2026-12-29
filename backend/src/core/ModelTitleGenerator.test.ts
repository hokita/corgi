import { beforeEach, describe, it, expect, vi } from 'vitest'
import { log } from '../log'
import {
  NodeTracerProvider,
  SimpleSpanProcessor,
  InMemorySpanExporter,
} from '@opentelemetry/sdk-trace-node'
import { startObservation } from '@langfuse/tracing'
import { ModelTitleGenerator, titleRequest } from './ModelTitleGenerator'
import { ScriptedAdapter } from './testing/ScriptedAdapter'

const exporter = new InMemorySpanExporter()
const tracerProvider = new NodeTracerProvider({
  spanProcessors: [new SimpleSpanProcessor(exporter)],
})
tracerProvider.register()

function finishedSpan(name: string) {
  return exporter.getFinishedSpans().find((s) => s.name === name)
}

beforeEach(() => {
  vi.restoreAllMocks()
  exporter.reset()
})

describe('ModelTitleGenerator', () => {
  it('returns the model title trimmed to 50 characters', async () => {
    const adapter = new ScriptedAdapter([], async () => ({ title: `  ${'T'.repeat(60)}  ` }))
    const title = await new ModelTitleGenerator(adapter).generateTitle('Hello')
    expect(title).toBe('T'.repeat(50))
  })

  it('asks for a structured title with the original prompt', async () => {
    const adapter = new ScriptedAdapter([], async () => ({ title: 'Learning Japanese' }))
    await new ModelTitleGenerator(adapter).generateTitle('I want to learn Japanese')
    const req = adapter.structuredRequests[0]
    expect(req.purpose).toBe('title')
    expect(req.prompt).toBe(
      'Generate a short title (max 50 characters, no quotes, no punctuation at end) ' +
        'for a conversation that starts with this message: "I want to learn Japanese"\n' +
        'Return only the title, nothing else.'
    )
    expect(req.schema).toEqual({
      type: 'object',
      properties: { title: { type: 'string' } },
      required: ['title'],
    })
  })

  it('falls back to the first 40 characters when the model fails', async () => {
    const error = vi.spyOn(log, 'error').mockImplementation(() => {})
    const adapter = new ScriptedAdapter([], async () => {
      throw new Error('API error')
    })
    expect(await new ModelTitleGenerator(adapter).generateTitle('A'.repeat(60))).toBe(
      'A'.repeat(40)
    )
    expect(error).toHaveBeenCalledWith('title.generation_failed', { error: expect.any(Error) })
  })

  it('falls back to the first 40 characters when the title is empty or missing', async () => {
    const empty = new ScriptedAdapter([], async () => ({ title: '  ' }))
    expect(await new ModelTitleGenerator(empty).generateTitle('B'.repeat(60))).toBe('B'.repeat(40))
    const missing = new ScriptedAdapter([], async () => ({}))
    expect(await new ModelTitleGenerator(missing).generateTitle('C'.repeat(60))).toBe(
      'C'.repeat(40)
    )
  })

  it('records a generate-title span that parents the adapter generation', async () => {
    const adapter = new ScriptedAdapter([], async () => {
      startObservation('title', {}, { asType: 'generation' }).end()
      return { title: 'Learning Japanese' }
    })
    await new ModelTitleGenerator(adapter).generateTitle('I want to learn Japanese')

    const root = finishedSpan('generate-title')!
    expect(JSON.parse(String(root.attributes['langfuse.observation.input']))).toBe(
      'I want to learn Japanese'
    )
    expect(JSON.parse(String(root.attributes['langfuse.observation.output']))).toBe(
      'Learning Japanese'
    )
    expect(finishedSpan('title')!.parentSpanContext?.spanId).toBe(root.spanContext().spanId)
  })

  it('marks the generate-title span as ERROR with the fallback on failure', async () => {
    vi.spyOn(log, 'error').mockImplementation(() => {})
    const adapter = new ScriptedAdapter([], async () => {
      throw new Error('API error')
    })
    await new ModelTitleGenerator(adapter).generateTitle('Hello there')
    const root = finishedSpan('generate-title')!
    expect(root.attributes['langfuse.observation.level']).toBe('ERROR')
    expect(JSON.parse(String(root.attributes['langfuse.observation.output']))).toBe('Hello there')
  })
})

describe('titleRequest', () => {
  it('asks the title model for a JSON title built from the first message', () => {
    expect(titleRequest('Plan a trip')).toEqual({
      purpose: 'title',
      prompt: expect.stringContaining('"Plan a trip"'),
      schema: {
        type: 'object',
        properties: { title: { type: 'string' } },
        required: ['title'],
      },
    })
  })
})
