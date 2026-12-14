import { beforeEach, describe, it, expect, vi } from 'vitest'
import {
  NodeTracerProvider,
  SimpleSpanProcessor,
  InMemorySpanExporter,
} from '@opentelemetry/sdk-trace-node'
import type { StepRequest } from '../../core/model'

const exporter = new InMemorySpanExporter()
const tracerProvider = new NodeTracerProvider({
  spanProcessors: [new SimpleSpanProcessor(exporter)],
})
tracerProvider.register()

const mockGenerateContentStream = vi.fn()
const mockGenerateContent = vi.fn()

vi.mock('@google/genai', () => ({
  GoogleGenAI: vi.fn().mockImplementation(function () {
    return {
      models: {
        generateContentStream: mockGenerateContentStream,
        generateContent: mockGenerateContent,
      },
    }
  }),
}))

import { GeminiAdapter } from './GeminiAdapter'

function request(): StepRequest {
  return {
    system: 'S',
    history: [],
    userMessage: 'Hi',
    previousSteps: [],
    tools: [],
    builtinTools: [],
    maxOutputTokens: 100,
    signal: new AbortController().signal,
  }
}

function streamOf(...chunks: unknown[]) {
  return (async function* () {
    for (const c of chunks) yield c
  })()
}

async function drain(iterable: AsyncIterable<unknown>, limit = Infinity): Promise<void> {
  let n = 0
  for await (const _ of iterable) {
    void _
    if (++n >= limit) break
  }
}

function finishedSpan(name: string) {
  return exporter.getFinishedSpans().find((s) => s.name === name)
}

beforeEach(() => {
  vi.clearAllMocks()
  exporter.reset()
})

describe('GeminiAdapter tracing', () => {
  it('records a model-step generation with model, provider, output and usage', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(
        { candidates: [{ content: { parts: [{ text: 'Hello' }] } }] },
        {
          candidates: [{ content: { parts: [{ text: ' world' }] } }],
          usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 7, totalTokenCount: 12 },
        }
      )
    )
    await drain(new GeminiAdapter('k').streamStep(request()))

    const gen = finishedSpan('model-step')
    expect(gen).toBeDefined()
    expect(gen!.attributes['langfuse.observation.type']).toBe('generation')
    expect(gen!.attributes['langfuse.observation.model.name']).toBe('gemini-3.6-flash')
    expect(gen!.attributes['langfuse.observation.metadata.provider']).toBe('gemini')
    expect(JSON.parse(String(gen!.attributes['langfuse.observation.output']))).toBe('Hello world')
    expect(JSON.parse(String(gen!.attributes['langfuse.observation.usage_details']))).toEqual({
      input: 5,
      output: 7,
      total: 12,
    })
  })

  it('ends the generation when the consumer stops early', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(
        { candidates: [{ content: { parts: [{ text: 'a' }] } }] },
        { candidates: [{ content: { parts: [{ text: 'b' }] } }] }
      )
    )
    await drain(new GeminiAdapter('k').streamStep(request()), 1)
    expect(
      JSON.parse(String(finishedSpan('model-step')!.attributes['langfuse.observation.output']))
    ).toBe('a')
  })

  it('marks the generation as ERROR when the reply is blocked', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf({ candidates: [{ finishReason: 'RECITATION', content: { parts: [] } }] })
    )
    await drain(new GeminiAdapter('k').streamStep(request()))
    const gen = finishedSpan('model-step')!
    expect(gen.attributes['langfuse.observation.level']).toBe('ERROR')
    expect(String(gen.attributes['langfuse.observation.status_message'])).toContain('RECITATION')
  })

  it('marks the generation as ERROR when the request fails', async () => {
    mockGenerateContentStream.mockRejectedValueOnce(new Error('network down'))
    await expect(drain(new GeminiAdapter('k').streamStep(request()))).rejects.toThrow(
      'network down'
    )
    const gen = finishedSpan('model-step')!
    expect(gen.attributes['langfuse.observation.level']).toBe('ERROR')
    expect(String(gen.attributes['langfuse.observation.status_message'])).toBe('network down')
  })

  it('names the structured generation after its purpose', async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: '{"suggestions":[]}',
      usageMetadata: { promptTokenCount: 3, totalTokenCount: 3 },
    })
    await new GeminiAdapter('k').generateStructured({
      purpose: 'suggestions',
      prompt: 'P',
      schema: { type: 'object' },
    })
    const gen = finishedSpan('suggestions')!
    expect(gen.attributes['langfuse.observation.model.name']).toBe('gemini-2.5-flash-lite')
    expect(JSON.parse(String(gen.attributes['langfuse.observation.usage_details']))).toEqual({
      input: 3,
      total: 3,
    })
  })

  it('marks the structured generation as ERROR on invalid JSON', async () => {
    mockGenerateContent.mockResolvedValueOnce({ text: 'nope' })
    await expect(
      new GeminiAdapter('k').generateStructured({
        purpose: 'title',
        prompt: 'P',
        schema: { type: 'object' },
      })
    ).rejects.toThrow()
    expect(finishedSpan('title')!.attributes['langfuse.observation.level']).toBe('ERROR')
  })
})
