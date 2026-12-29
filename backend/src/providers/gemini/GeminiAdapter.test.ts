import { beforeEach, describe, it, expect, vi } from 'vitest'
import type { CompletedStep, StepEvent, StepRequest, ToolSpec } from '../../core/model'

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

import { GoogleGenAI } from '@google/genai'
import { GeminiAdapter } from './GeminiAdapter'

describe('GeminiAdapter client', () => {
  it('uses the v1beta Gemini API, which supports JSON mode, system instructions and tools', () => {
    new GeminiAdapter('test-key')
    expect(GoogleGenAI).toHaveBeenLastCalledWith({ apiKey: 'test-key', apiVersion: 'v1beta' })
  })
})

interface StreamCall {
  model: string
  contents: { role: string; parts: unknown[] }[]
  config: {
    systemInstruction?: string
    maxOutputTokens?: number
    tools?: { functionDeclarations?: unknown[]; googleSearch?: object }[]
    toolConfig?: object
    abortSignal?: AbortSignal
  }
}

function streamCall(index = 0): StreamCall {
  return mockGenerateContentStream.mock.calls[index][0] as StreamCall
}

const SPEC: ToolSpec = {
  name: 'get_hacker_news_briefing',
  description: 'Fetch HN',
  inputSchema: { type: 'object', properties: {}, required: [] },
}

function request(overrides: Partial<StepRequest> = {}): StepRequest {
  return {
    system: 'SYSTEM',
    history: [],
    userMessage: 'Hi',
    previousSteps: [],
    tools: [SPEC],
    builtinTools: [],
    maxOutputTokens: 15000,
    signal: new AbortController().signal,
    ...overrides,
  }
}

function chunk(parts: unknown[], extra: Record<string, unknown> = {}) {
  return { candidates: [{ content: { parts }, ...extra }] }
}

function streamOf(...chunks: unknown[]) {
  return (async function* () {
    for (const c of chunks) yield c
  })()
}

async function events(adapter: GeminiAdapter, req: StepRequest): Promise<StepEvent[]> {
  const out: StepEvent[] = []
  for await (const e of adapter.streamStep(req)) out.push(e)
  return out
}

function nonEnd(list: StepEvent[]): StepEvent[] {
  return list.filter((e) => e.type !== 'step.end')
}

function endOf(list: StepEvent[]): Extract<StepEvent, { type: 'step.end' }> {
  const end = list.find((e) => e.type === 'step.end')
  if (end?.type !== 'step.end') throw new Error('no step.end')
  return end
}

describe('GeminiAdapter.streamStep request', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGenerateContentStream.mockReset()
    mockGenerateContent.mockReset()
  })

  it('sends the chat model, system prompt, maxOutputTokens and abort signal', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(streamOf(chunk([{ text: 'ok' }])))
    const signal = new AbortController().signal
    await events(new GeminiAdapter('k'), request({ signal }))
    const call = streamCall()
    expect(call.model).toBe('gemini-3.6-flash')
    expect(call.config.systemInstruction).toBe('SYSTEM')
    expect(call.config.maxOutputTokens).toBe(15000)
    expect(call.config.abortSignal).toBe(signal)
  })

  it('maps history roles and appends the user message', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(streamOf(chunk([{ text: 'ok' }])))
    await events(
      new GeminiAdapter('k'),
      request({
        history: [
          { role: 'user', content: 'first message' },
          { role: 'assistant', content: 'first reply' },
        ],
        userMessage: 'second message',
      })
    )
    expect(streamCall().contents).toEqual([
      { role: 'user', parts: [{ text: 'first message' }] },
      { role: 'model', parts: [{ text: 'first reply' }] },
      { role: 'user', parts: [{ text: 'second message' }] },
    ])
  })

  it('declares tools with parametersJsonSchema', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(streamOf(chunk([{ text: 'ok' }])))
    await events(new GeminiAdapter('k'), request())
    expect(streamCall().config.tools).toEqual([
      {
        functionDeclarations: [
          {
            name: 'get_hacker_news_briefing',
            description: 'Fetch HN',
            parametersJsonSchema: { type: 'object', properties: {}, required: [] },
          },
        ],
      },
    ])
    expect(streamCall().config.toolConfig).toBeUndefined()
  })

  it('adds googleSearch and includeServerSideToolInvocations for web_search', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(streamOf(chunk([{ text: 'ok' }])))
    await events(new GeminiAdapter('k'), request({ builtinTools: ['web_search'] }))
    expect(streamCall().config.tools).toContainEqual({ googleSearch: {} })
    expect(streamCall().config.toolConfig).toEqual({ includeServerSideToolInvocations: true })
  })
})

describe('GeminiAdapter.streamStep events', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGenerateContentStream.mockReset()
    mockGenerateContent.mockReset()
  })

  it('maps text parts to text deltas and skips thought parts', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(chunk([{ text: 'Planning...', thought: true }, { text: 'answer' }]))
    )
    const list = await events(new GeminiAdapter('k'), request())
    expect(nonEnd(list)).toEqual([{ type: 'text.delta', text: 'answer' }])
  })

  it('does not emit text from a chunk that carries a function call', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(
        chunk([{ text: 'calling now' }, { functionCall: { name: 'get_hacker_news_briefing' } }])
      )
    )
    const list = await events(new GeminiAdapter('k'), request())
    expect(nonEnd(list)).toEqual([
      {
        type: 'tool_call',
        call: {
          callId: 'get_hacker_news_briefing-0-0',
          name: 'get_hacker_news_briefing',
          args: {},
        },
      },
    ])
  })

  it('keeps text from a chunk with a function call in a follow-up step', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(chunk([{ functionCall: { name: 'get_hacker_news_briefing' } }]))
    )
    const adapter = new GeminiAdapter('k')
    const first = endOf(await events(adapter, request()))
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(chunk([{ text: 'The answer' }, { functionCall: { name: 'get_english_mistakes' } }]))
    )
    const list = await events(
      adapter,
      request({ previousSteps: [{ providerState: first.providerState, results: [] }] })
    )
    expect(nonEnd(list)).toContainEqual({ type: 'text.delta', text: 'The answer' })
  })

  it('uses the function call id from Gemini when present', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(chunk([{ functionCall: { id: 'fc-1', name: 'x', args: { a: 1 } } }]))
    )
    const list = await events(new GeminiAdapter('k'), request())
    expect(nonEnd(list)).toEqual([
      { type: 'tool_call', call: { callId: 'fc-1', name: 'x', args: { a: 1 } } },
    ])
  })

  it('ends with complete, tool_calls or max_tokens and neutral usage', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(chunk([{ text: 'part' }]), chunk([], { finishReason: 'MAX_TOKENS' }), {
        candidates: [],
        usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 7, totalTokenCount: 12 },
      })
    )
    const end = endOf(await events(new GeminiAdapter('k'), request()))
    expect(end.reason).toBe('max_tokens')
    expect(end.raw).toEqual({ stopReason: 'MAX_TOKENS' })
    expect(end.usage).toEqual({ input: 5, output: 7, total: 12 })

    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(chunk([{ functionCall: { name: 'x' } }], { finishReason: 'STOP' }))
    )
    expect(endOf(await events(new GeminiAdapter('k'), request())).reason).toBe('tool_calls')
  })

  it('ends with content_filter at the first blocked chunk', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(
        chunk([{ text: 'The story begins' }]),
        chunk([{ text: 'hidden' }], { finishReason: 'RECITATION' }),
        chunk([{ text: 'never' }])
      )
    )
    const list = await events(new GeminiAdapter('k'), request())
    expect(nonEnd(list)).toEqual([{ type: 'text.delta', text: 'The story begins' }])
    expect(endOf(list)).toMatchObject({
      reason: 'content_filter',
      raw: { stopReason: 'RECITATION' },
    })
  })

  it('ends with content_filter when prompt feedback reports a block', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf({ candidates: undefined, promptFeedback: { blockReason: 'SAFETY' } })
    )
    const end = endOf(await events(new GeminiAdapter('k'), request()))
    expect(end).toMatchObject({ reason: 'content_filter', raw: { stopReason: 'SAFETY' } })
  })
})

describe('GeminiAdapter replay state', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGenerateContentStream.mockReset()
    mockGenerateContent.mockReset()
  })

  it('replays the raw model content, including signature-only parts, in the next step', async () => {
    const signaturePart = { text: '', thoughtSignature: 'sig-A' }
    const callPart = { functionCall: { name: 'get_hacker_news_briefing', args: {} } }
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(chunk([signaturePart]), chunk([callPart]))
    )
    const adapter = new GeminiAdapter('k')
    const first = endOf(await events(adapter, request()))

    mockGenerateContentStream.mockResolvedValueOnce(streamOf(chunk([{ text: 'Briefing' }])))
    await events(
      adapter,
      request({
        previousSteps: [
          {
            providerState: first.providerState,
            results: [
              {
                callId: 'get_hacker_news_briefing-0-0',
                name: 'get_hacker_news_briefing',
                result: { stories: [] },
              },
            ],
          },
        ],
      })
    )
    expect(streamCall(1).contents).toEqual([
      { role: 'user', parts: [{ text: 'Hi' }] },
      { role: 'model', parts: [signaturePart, callPart] },
      {
        role: 'user',
        parts: [
          { functionResponse: { name: 'get_hacker_news_briefing', response: { stories: [] } } },
        ],
      },
    ])
  })

  it('sends the Gemini function call id back with its response', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(chunk([{ functionCall: { id: 'fc-1', name: 'x', args: {} } }]))
    )
    const adapter = new GeminiAdapter('k')
    const first = endOf(await events(adapter, request()))
    mockGenerateContentStream.mockResolvedValueOnce(streamOf(chunk([{ text: 'ok' }])))
    await events(
      adapter,
      request({
        previousSteps: [
          {
            providerState: first.providerState,
            results: [{ callId: 'fc-1', name: 'x', result: { ok: true } }],
          },
        ],
      })
    )
    expect(streamCall(1).contents[2]).toEqual({
      role: 'user',
      parts: [{ functionResponse: { id: 'fc-1', name: 'x', response: { ok: true } } }],
    })
  })

  it('rejects provider state from another adapter', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(streamOf(chunk([{ text: 'ok' }])))
    await expect(
      events(
        new GeminiAdapter('k'),
        request({ previousSteps: [{ providerState: { adapter: 'other', data: {} }, results: [] }] })
      )
    ).rejects.toThrow('provider state')
  })
})

describe('GeminiAdapter.generateStructured', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGenerateContentStream.mockReset()
    mockGenerateContent.mockReset()
  })

  it('asks the lite model for JSON with the given schema and returns the parsed value', async () => {
    mockGenerateContent.mockResolvedValueOnce({ text: '{"suggestions":["Yes"]}' })
    const signal = new AbortController().signal
    const schema = { type: 'object' as const }
    const value = await new GeminiAdapter('k').generateStructured({
      purpose: 'suggestions',
      system: 'SYS',
      prompt: 'PROMPT',
      schema,
      maxOutputTokens: 128,
      signal,
    })
    expect(value).toEqual({ suggestions: ['Yes'] })
    expect(mockGenerateContent).toHaveBeenCalledWith({
      model: 'gemini-2.5-flash-lite',
      contents: 'PROMPT',
      config: {
        systemInstruction: 'SYS',
        responseMimeType: 'application/json',
        responseJsonSchema: schema,
        maxOutputTokens: 128,
        abortSignal: signal,
      },
    })
  })

  it('hands the usage it already has to onUsage, or undefined when the reply carries none', async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: '{"suggestions":[]}',
      usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 30, thoughtsTokenCount: 5 },
    })
    mockGenerateContent.mockResolvedValueOnce({ text: '{"suggestions":[]}' })
    const onUsage = vi.fn()
    const request = { purpose: 'suggestions' as const, prompt: 'P', schema: {}, onUsage }
    await new GeminiAdapter('k').generateStructured(request)
    await new GeminiAdapter('k').generateStructured(request)
    expect(onUsage.mock.calls).toEqual([
      [expect.objectContaining({ input: 200, output: 30, reasoning: 5 })],
      [undefined],
    ])
  })

  it('uses the title model for titles', async () => {
    mockGenerateContent.mockResolvedValueOnce({ text: '{"title":"T"}' })
    await new GeminiAdapter('k').generateStructured({
      purpose: 'title',
      prompt: 'P',
      schema: { type: 'object' },
    })
    expect(mockGenerateContent.mock.calls[0][0]).toMatchObject({ model: 'gemini-2.5-flash-lite' })
  })

  it('uses the models it was built with for chat, titles and suggestions', async () => {
    const adapter = new GeminiAdapter('k', { chat: 'c', title: 't', suggestions: 's' })
    mockGenerateContentStream.mockResolvedValueOnce(streamOf(chunk([{ text: 'ok' }])))
    mockGenerateContent.mockResolvedValue({ text: '{}' })
    await events(adapter, request())
    await adapter.generateStructured({ purpose: 'title', prompt: 'P', schema: {} })
    await adapter.generateStructured({ purpose: 'suggestions', prompt: 'P', schema: {} })
    expect(streamCall().model).toBe('c')
    expect(mockGenerateContent.mock.calls.map(([call]) => call.model)).toEqual(['t', 's'])
  })

  it('throws when the model returns invalid JSON', async () => {
    mockGenerateContent.mockResolvedValueOnce({ text: 'not json' })
    await expect(
      new GeminiAdapter('k').generateStructured({
        purpose: 'suggestions',
        prompt: 'P',
        schema: { type: 'object' },
      })
    ).rejects.toThrow()
  })
})

describe('GeminiAdapter web search events', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGenerateContentStream.mockReset()
    mockGenerateContent.mockReset()
  })

  it('maps server-side Google Search tool call and response parts to web_search events', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(
        chunk([{ toolCall: { id: 't1', toolType: 'GOOGLE_SEARCH_WEB', args: { q: 'x' } } }]),
        chunk([{ toolResponse: { id: 't1', toolType: 'GOOGLE_SEARCH_WEB', response: {} } }]),
        chunk([{ text: 'Found' }])
      )
    )
    const list = await events(new GeminiAdapter('k'), request({ builtinTools: ['web_search'] }))
    expect(nonEnd(list)).toEqual([
      { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 't1' },
      { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: 't1' },
      { type: 'text.delta', text: 'Found' },
    ])
  })

  it('ignores server-side tool parts of other tool types', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(chunk([{ toolCall: { id: 'u1', toolType: 'URL_CONTEXT' } }, { text: 'Ok' }]))
    )
    const list = await events(new GeminiAdapter('k'), request({ builtinTools: ['web_search'] }))
    expect(nonEnd(list)).toEqual([{ type: 'text.delta', text: 'Ok' }])
  })

  it('reports a search once from grounding metadata when no tool parts were sent', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(
        chunk([{ text: 'A' }], { groundingMetadata: { webSearchQueries: ['q1'] } }),
        chunk([{ text: 'B' }], { groundingMetadata: { webSearchQueries: ['q1'] } })
      )
    )
    const list = await events(new GeminiAdapter('k'), request({ builtinTools: ['web_search'] }))
    expect(nonEnd(list).filter((e) => e.type !== 'citations')).toEqual([
      { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 'web_search-0' },
      { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: 'web_search-0' },
      { type: 'text.delta', text: 'A' },
      { type: 'text.delta', text: 'B' },
    ])
  })

  it('does not report grounding metadata again after tool parts reported the search', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(
        chunk([{ toolCall: { id: 't1', toolType: 'GOOGLE_SEARCH_WEB' } }]),
        chunk([{ toolResponse: { id: 't1', toolType: 'GOOGLE_SEARCH_WEB' } }]),
        chunk([{ text: 'A' }], { groundingMetadata: { webSearchQueries: ['q1'] } })
      )
    )
    const list = await events(new GeminiAdapter('k'), request({ builtinTools: ['web_search'] }))
    expect(nonEnd(list).filter((e) => e.type === 'builtin_tool')).toHaveLength(2)
  })

  const chartCall = { functionCall: { name: 'render_chart', args: {} } }
  const searchCall = (id: string) => ({ toolCall: { id, toolType: 'GOOGLE_SEARCH_WEB' } })
  const searchResponse = (id: string) => ({ toolResponse: { id, toolType: 'GOOGLE_SEARCH_WEB' } })

  async function completedStep(...chunks: unknown[]) {
    mockGenerateContentStream.mockResolvedValueOnce(streamOf(...chunks))
    const end = endOf(
      await events(new GeminiAdapter('k'), request({ builtinTools: ['web_search'] }))
    )
    return { providerState: end.providerState, results: [] }
  }

  async function laterStep(previous: CompletedStep, ...chunks: unknown[]) {
    mockGenerateContentStream.mockResolvedValueOnce(streamOf(...chunks))
    return events(
      new GeminiAdapter('k'),
      request({ builtinTools: ['web_search'], previousSteps: [previous] })
    )
  }

  it('does not report a second search when a later step is grounded on the earlier search', async () => {
    const first = await completedStep(
      chunk([searchCall('t1')]),
      chunk([searchResponse('t1')]),
      chunk([chartCall])
    )
    const list = await laterStep(
      first,
      chunk([{ text: 'CPI rose.' }], {
        groundingMetadata: {
          webSearchQueries: ['japan cpi'],
          groundingChunks: [{ web: { uri: 'https://example.com/cpi', title: 'CPI' } }],
        },
      })
    )
    expect(list.filter((e) => e.type === 'builtin_tool')).toEqual([])
    expect(list.find((e) => e.type === 'citations')).toMatchObject({
      queries: ['japan cpi'],
      sources: [{ url: 'https://example.com/cpi' }],
    })
  })

  it('does not report a second search after an earlier step reported one from grounding metadata', async () => {
    const first = await completedStep(
      chunk([chartCall], { groundingMetadata: { webSearchQueries: ['q1'] } })
    )
    const list = await laterStep(
      first,
      chunk([{ text: 'A' }], { groundingMetadata: { webSearchQueries: ['q1'] } })
    )
    expect(list.filter((e) => e.type === 'builtin_tool')).toEqual([])
  })

  it('still reports a new search that a later step runs', async () => {
    const first = await completedStep(
      chunk([searchCall('t1')]),
      chunk([searchResponse('t1')]),
      chunk([chartCall])
    )
    const list = await laterStep(
      first,
      chunk([searchCall('t2')]),
      chunk([searchResponse('t2')]),
      chunk([{ text: 'More.' }], { groundingMetadata: { webSearchQueries: ['q2'] } })
    )
    expect(list.filter((e) => e.type === 'builtin_tool')).toEqual([
      { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 't2' },
      { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: 't2' },
    ])
  })

  it('keeps the server-side tool parts in the replayed model content', async () => {
    const callPart = { toolCall: { id: 't1', toolType: 'GOOGLE_SEARCH_WEB' } }
    const responsePart = { toolResponse: { id: 't1', toolType: 'GOOGLE_SEARCH_WEB' } }
    const fn = { functionCall: { name: 'get_hacker_news_briefing', args: {} } }
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(chunk([callPart]), chunk([responsePart]), chunk([fn]))
    )
    const end = endOf(
      await events(new GeminiAdapter('k'), request({ builtinTools: ['web_search'] }))
    )
    expect(end.providerState.data).toMatchObject({
      modelContent: { role: 'model', parts: [callPart, responsePart, fn] },
    })
  })
})

describe('GeminiAdapter reasoning summaries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGenerateContentStream.mockReset()
  })

  it('asks for thought summaries only when summaries are requested', async () => {
    mockGenerateContentStream.mockResolvedValue(streamOf(chunk([{ text: 'ok' }])))
    await events(new GeminiAdapter('k'), request({ reasoning: { summaries: true } }))
    expect(streamCall(0).config).toMatchObject({ thinkingConfig: { includeThoughts: true } })
    mockGenerateContentStream.mockResolvedValue(streamOf(chunk([{ text: 'ok' }])))
    await events(new GeminiAdapter('k'), request())
    expect(streamCall(1).config).not.toHaveProperty('thinkingConfig')
  })

  it('maps thought text to reasoning deltas when summaries are requested', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(
        chunk([{ text: '**Planning** the reply', thought: true }]),
        chunk([{ text: '', thought: true, thoughtSignature: 'sig' }]),
        chunk([{ text: 'Answer' }])
      )
    )
    const list = await events(new GeminiAdapter('k'), request({ reasoning: { summaries: true } }))
    expect(nonEnd(list)).toEqual([
      { type: 'reasoning.delta', text: '**Planning** the reply' },
      { type: 'text.delta', text: 'Answer' },
    ])
  })

  it('keeps thought text hidden when summaries are not requested', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(chunk([{ text: 'secret plan', thought: true }, { text: 'Answer' }]))
    )
    const list = await events(new GeminiAdapter('k'), request())
    expect(nonEnd(list)).toEqual([{ type: 'text.delta', text: 'Answer' }])
  })
})

describe('GeminiAdapter citations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGenerateContentStream.mockReset()
  })

  const grounding = {
    webSearchQueries: ['tokyo rent 2026'],
    groundingChunks: [
      {
        web: {
          uri: 'https://vertexaisearch.example/r1',
          title: 'example.com',
          domain: 'example.com',
        },
      },
      { web: { uri: 'https://vertexaisearch.example/r2', title: 'news.example' } },
      { retrievedContext: { uri: 'gs://bucket/doc' } },
    ],
    searchEntryPoint: { renderedContent: '<div class="chips">Search</div>' },
  }

  it('emits citations from grounding metadata just before the step ends', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      streamOf(
        chunk([{ text: 'Rents rose' }]),
        chunk([{ text: '.' }], { groundingMetadata: grounding })
      )
    )
    const list = await events(new GeminiAdapter('k'), request({ builtinTools: ['web_search'] }))
    const types = list.map((e) => e.type)
    expect(types.slice(-2)).toEqual(['citations', 'step.end'])
    expect(list[list.length - 2]).toEqual({
      type: 'citations',
      queries: ['tokyo rent 2026'],
      sources: [
        { title: 'example.com', url: 'https://vertexaisearch.example/r1', domain: 'example.com' },
        { title: 'news.example', url: 'https://vertexaisearch.example/r2' },
      ],
      attribution: { provider: 'google', html: '<div class="chips">Search</div>' },
    })
  })

  it('emits no citations for an ungrounded step', async () => {
    mockGenerateContentStream.mockResolvedValueOnce(streamOf(chunk([{ text: 'Plain' }])))
    const list = await events(new GeminiAdapter('k'), request())
    expect(list.map((e) => e.type)).not.toContain('citations')
  })
})
