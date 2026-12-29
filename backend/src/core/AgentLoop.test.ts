import { beforeEach, describe, it, expect, vi } from 'vitest'
import { log } from '../log'
import type { StreamItem, FunctionExecutor } from '../providers/AIProvider'
import { AgentLoop } from './AgentLoop'
import { ScriptedAdapter, text, toolCall, stepEnd } from './testing/ScriptedAdapter'
import type { ModelAdapter as ModelAdapterLike, StructuredRequest } from './model'

const noopExecutor: FunctionExecutor = vi.fn().mockResolvedValue({})

async function collect(stream: AsyncIterable<StreamItem>): Promise<StreamItem[]> {
  const items: StreamItem[] = []
  for await (const item of stream) items.push(item)
  return items
}

function withoutActivity(items: StreamItem[]): StreamItem[] {
  return items.filter((i) => typeof i === 'string' || i.type !== 'activity')
}

function loopWith(adapter: ScriptedAdapter, webSearch = false): AgentLoop {
  return new AgentLoop(adapter, { webSearch })
}

describe('AgentLoop', () => {
  beforeEach(() => vi.clearAllMocks())

  it('yields text deltas in order', async () => {
    const adapter = new ScriptedAdapter([[text('Hello'), text(' world'), stepEnd()]])
    const items = await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    expect(items).toEqual(['Hello', ' world'])
  })

  it('skips empty text deltas', async () => {
    const adapter = new ScriptedAdapter([[text('Hello'), text(''), text(' world'), stepEnd()]])
    const items = await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    expect(items).toEqual(['Hello', ' world'])
  })

  it('includes the current JST datetime in the system prompt', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-27T10:00:00.000Z'))
    const adapter = new ScriptedAdapter([[text('reply'), stepEnd()]])
    await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    expect(adapter.requests[0].system).toContain('2026-06-27 19:00:00 JST')
    vi.useRealTimers()
  })

  it('passes history, the user message, tools and maxOutputTokens 15000', async () => {
    const adapter = new ScriptedAdapter([[text('reply'), stepEnd()]])
    const history = [
      { role: 'user' as const, content: 'first message' },
      { role: 'assistant' as const, content: 'first reply' },
    ]
    await collect(loopWith(adapter).chatStream(history, 'second message', noopExecutor))
    const req = adapter.requests[0]
    expect(req.history).toEqual(history)
    expect(req.userMessage).toBe('second message')
    expect(req.maxOutputTokens).toBe(15000)
    expect(req.previousSteps).toEqual([])
    expect(req.tools.map((t) => t.name)).toContain('save_english_mistake')
    expect(req.tools.map((t) => t.name)).not.toContain('suggest_options')
  })

  it('requests web_search only when webSearch is enabled', async () => {
    const withSearch = new ScriptedAdapter([[text('a'), stepEnd()]])
    await collect(loopWith(withSearch, true).chatStream([], 'Hi', noopExecutor))
    expect(withSearch.requests[0].builtinTools).toEqual(['web_search'])

    const without = new ScriptedAdapter([[text('a'), stepEnd()]])
    await collect(loopWith(without, false).chatStream([], 'Hi', noopExecutor))
    expect(without.requests[0].builtinTools).toEqual([])
  })

  it('throws when a step ends with content_filter', async () => {
    const adapter = new ScriptedAdapter([
      [text('The story begins'), stepEnd('content_filter', { stopReason: 'RECITATION' })],
    ])
    await expect(collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))).rejects.toThrow(
      'blocked: RECITATION'
    )
  })

  it('appends the truncation notice when a step with text hits max_tokens', async () => {
    const warnSpy = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const adapter = new ScriptedAdapter([[text('First story'), stepEnd('max_tokens')]])
    const items = await collect(loopWith(adapter).chatStream([], 'Brief me', noopExecutor))
    expect(items).toEqual([
      'First story',
      {
        type: 'notice',
        kind: 'truncated',
        text: 'Response truncated — output token limit reached.',
      },
    ])
    expect(warnSpy).toHaveBeenCalledWith('agent.truncated')
    warnSpy.mockRestore()
  })

  it('runs a second step only when the first had tool calls and no text', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockResolvedValue({ stories: [] })
    const adapter = new ScriptedAdapter([
      [toolCall('get_hacker_news_briefing'), stepEnd('tool_calls', { data: 'state-1' })],
      [text('# Briefing'), stepEnd()],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'Brief me', executeFn))
    expect(withoutActivity(items)).toEqual(['# Briefing'])
    expect(adapter.requests).toHaveLength(2)
    expect(executeFn).toHaveBeenCalledWith('get_hacker_news_briefing', {})
  })

  it('does not run a second step when the first had text and tool calls', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockResolvedValue({ result: 'saved' })
    const adapter = new ScriptedAdapter([
      [text('Nice!'), toolCall('save_english_mistake', { a: 1 }), stepEnd('tool_calls')],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'I go yesterday', executeFn))
    expect(items).toEqual(['Nice!'])
    expect(adapter.requests).toHaveLength(1)
    expect(executeFn).toHaveBeenCalledWith('save_english_mistake', { a: 1 })
  })

  it('passes the first step providerState and results to the second step unchanged', async () => {
    const executeFn: FunctionExecutor = vi
      .fn()
      .mockResolvedValueOnce({ mistakes: ['m1'] })
      .mockResolvedValueOnce({ stories: [] })
    const adapter = new ScriptedAdapter([
      [
        toolCall('get_english_mistakes', { category: 'grammar' }, 'c1'),
        toolCall('get_hacker_news_briefing', {}, 'c2'),
        stepEnd('tool_calls', { data: { raw: 'sig-A' } }),
      ],
      [text('Done'), stepEnd()],
    ])
    await collect(loopWith(adapter).chatStream([], 'Hi', executeFn))
    expect(adapter.requests[1].previousSteps).toEqual([
      {
        providerState: { adapter: 'scripted', data: { raw: 'sig-A' } },
        results: [
          { callId: 'c1', name: 'get_english_mistakes', result: { mistakes: ['m1'] } },
          { callId: 'c2', name: 'get_hacker_news_briefing', result: { stories: [] } },
        ],
      },
    ])
  })

  it('streams follow-up text and ignores follow-up tool calls like the two-pass flow', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockResolvedValue({ stories: [] })
    const adapter = new ScriptedAdapter([
      [toolCall('get_hacker_news_briefing'), stepEnd('tool_calls')],
      [toolCall('get_english_mistakes'), text('The answer'), stepEnd('tool_calls')],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'Brief me', executeFn))
    expect(withoutActivity(items)).toEqual(['The answer'])
    expect(executeFn).toHaveBeenCalledTimes(1)
    expect(executeFn).toHaveBeenCalledWith('get_hacker_news_briefing', {})
    expect(adapter.requests).toHaveLength(2)
  })

  it('still runs the follow-up when the tool step hit max_tokens', async () => {
    const warnSpy = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const adapter = new ScriptedAdapter([
      [toolCall('get_hacker_news_briefing'), stepEnd('max_tokens')],
      [text('# Briefing'), stepEnd()],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'Brief me', noopExecutor))
    expect(adapter.requests).toHaveLength(2)
    expect(withoutActivity(items)).toEqual(['# Briefing'])
    warnSpy.mockRestore()
  })

  it('appends the truncation notice when the follow-up hits max_tokens', async () => {
    const warnSpy = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const adapter = new ScriptedAdapter([
      [toolCall('get_hacker_news_briefing'), stepEnd('tool_calls')],
      [text('Partial briefing'), stepEnd('max_tokens')],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'Brief me', noopExecutor))
    expect(withoutActivity(items)).toEqual([
      'Partial briefing',
      {
        type: 'notice',
        kind: 'truncated',
        text: 'Response truncated — output token limit reached.',
      },
    ])
    warnSpy.mockRestore()
  })

  it('stops, aborts the request and yields the repetition notice when text loops', async () => {
    const warnSpy = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const loopSentence =
      "Let me know if you'd like to review your English mistakes from this conversation. "
    const adapter = new ScriptedAdapter([
      [
        text('Enjoy diving into the threads! '),
        ...Array.from({ length: 100 }, () => text(loopSentence)),
        stepEnd(),
      ],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    expect(items[0]).toBe('Enjoy diving into the threads! ')
    expect(items[items.length - 1]).toEqual({
      type: 'notice',
      kind: 'repetition',
      text: 'Response stopped — the model was repeating itself.',
    })
    expect(adapter.yielded).toBeLessThan(10)
    expect(adapter.requests[0].signal.aborted).toBe(true)
    expect(adapter.structuredRequests).toHaveLength(0)
    expect(warnSpy).toHaveBeenCalledWith('agent.repetition_loop')
    warnSpy.mockRestore()
  })

  it('does not abort the request on a normal reply', async () => {
    const adapter = new ScriptedAdapter([[text('A perfectly ordinary answer.'), stepEnd()]])
    await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    expect(adapter.requests[0].signal.aborted).toBe(false)
  })

  it('stops the follow-up step when the model loops after a tool call', async () => {
    const warnSpy = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const loopSentence = 'Let me know where you would like to go next! '
    const adapter = new ScriptedAdapter([
      [toolCall('get_hacker_news_briefing'), stepEnd('tool_calls')],
      [
        text('# Briefing\n\nStories here.\n\n'),
        ...Array.from({ length: 100 }, () => text(loopSentence)),
        stepEnd(),
      ],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'Brief me', noopExecutor))
    expect(withoutActivity(items)[0]).toBe('# Briefing\n\nStories here.\n\n')
    expect(items[items.length - 1]).toEqual({
      type: 'notice',
      kind: 'repetition',
      text: 'Response stopped — the model was repeating itself.',
    })
    expect(adapter.requests[1].signal.aborted).toBe(true)
    warnSpy.mockRestore()
  })
})

describe('AgentLoop suggestions', () => {
  it('passes a failed suggestion call to onSuggestionError and still ends the reply', async () => {
    const refused = Object.assign(new Error('payment required'), { status: 402 })
    const adapter = new ScriptedAdapter([[text('Here are your options.'), stepEnd()]], async () =>
      Promise.reject(refused)
    )
    const onSuggestionError = vi.fn()
    const items = await collect(
      loopWith(adapter).chatStream([], 'Options?', noopExecutor, undefined, {
        outputMode: 'tools',
        onSuggestionError,
      })
    )
    expect(items).toEqual(['Here are your options.'])
    expect(onSuggestionError).toHaveBeenCalledWith(refused)
  })

  it('reports the suggestion call usage only when onSuggestionUsage is set', async () => {
    const respond = async (req: StructuredRequest) => {
      req.onUsage?.({ input: 40, output: 8 })
      return { suggestions: ['Yes'] }
    }
    const withOption = new ScriptedAdapter([[text('Reply.'), stepEnd()]], respond)
    const onSuggestionUsage = vi.fn()
    await collect(
      loopWith(withOption).chatStream([], 'Q?', noopExecutor, undefined, {
        outputMode: 'tools',
        onSuggestionUsage,
      })
    )
    expect(onSuggestionUsage).toHaveBeenCalledWith({ input: 40, output: 8 })

    const chat = new ScriptedAdapter([[text('Reply.'), stepEnd()]], respond)
    await collect(loopWith(chat).chatStream([], 'Q?', noopExecutor))
    expect(chat.structuredRequests[0]).not.toHaveProperty('onUsage')
  })

  it('yields suggestions from generateStructured after the reply', async () => {
    const adapter = new ScriptedAdapter(
      [[text('Here are your options.'), stepEnd()]],
      async () => ({
        suggestions: ['Yes', 'No', 'Maybe'],
      })
    )
    const items = await collect(loopWith(adapter).chatStream([], 'Options?', noopExecutor))
    expect(items).toEqual([
      'Here are your options.',
      { type: 'suggestions', items: ['Yes', 'No', 'Maybe'] },
    ])
  })

  it('asks for suggestions with the suggestion prompt, a JSON schema and 128 tokens', async () => {
    const adapter = new ScriptedAdapter([[text('A reply.'), stepEnd()]])
    await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    const req = adapter.structuredRequests[0]
    expect(req.purpose).toBe('suggestions')
    expect(req.maxOutputTokens).toBe(128)
    expect(req.system).toContain('tappable suggestion buttons')
    expect(req.prompt).toContain('User: Hi\nAssistant: A reply.')
    expect(req.schema).toEqual({
      type: 'object',
      properties: { suggestions: { type: 'array', items: { type: 'string' } } },
      required: ['suggestions'],
    })
    expect(req.signal).toBeInstanceOf(AbortSignal)
  })

  it('generates suggestions after a tool-driven follow-up reply', async () => {
    const adapter = new ScriptedAdapter(
      [
        [toolCall('get_hacker_news_briefing'), stepEnd('tool_calls')],
        [text('# Briefing'), stepEnd()],
      ],
      async () => ({ suggestions: ['More on: Rust async'] })
    )
    const items = await collect(loopWith(adapter).chatStream([], 'Brief me', noopExecutor))
    expect(withoutActivity(items)).toEqual([
      '# Briefing',
      { type: 'suggestions', items: ['More on: Rust async'] },
    ])
  })

  it('aborts a stalled suggestion request after 5 seconds and keeps the reply', async () => {
    vi.useFakeTimers()
    const errorSpy = vi.spyOn(log, 'error').mockImplementation(() => {})
    const adapter = new ScriptedAdapter(
      [[text('A reply.'), stepEnd()]],
      (req) =>
        new Promise((_resolve, reject) => {
          req.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
    )
    const result = collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    await vi.advanceTimersByTimeAsync(0)
    expect(adapter.structuredRequests).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(result).resolves.toEqual(['A reply.'])
    expect(adapter.structuredRequests[0].signal?.aborted).toBe(true)
    errorSpy.mockRestore()
    vi.useRealTimers()
  })

  it('does not fail the reply when suggestion generation throws', async () => {
    const errorSpy = vi.spyOn(log, 'error').mockImplementation(() => {})
    const adapter = new ScriptedAdapter([[text('A reply.'), stepEnd()]], async () => {
      throw new Error('model down')
    })
    const items = await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    expect(items).toEqual(['A reply.'])
    expect(errorSpy).toHaveBeenCalledWith('agent.suggestions_failed', { error: expect.any(Error) })
    errorSpy.mockRestore()
  })

  it('yields no suggestions for an empty list', async () => {
    const adapter = new ScriptedAdapter([[text('Done.'), stepEnd()]], async () => ({
      suggestions: [],
    }))
    const items = await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    expect(items).toEqual(['Done.'])
  })

  it('does not request suggestions when the reply is empty', async () => {
    const adapter = new ScriptedAdapter([[stepEnd()]])
    await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    expect(adapter.structuredRequests).toHaveLength(0)
  })
})

describe('AgentLoop cancellation', () => {
  it('aborts the model request when the caller signal aborts', async () => {
    const caller = new AbortController()
    const adapter = new ScriptedAdapter([[text('First'), text(' second'), stepEnd()]])
    const items: StreamItem[] = []
    for await (const item of loopWith(adapter).chatStream([], 'Hi', noopExecutor, caller.signal)) {
      items.push(item)
      caller.abort()
    }
    expect(items).toEqual(['First'])
    expect(adapter.requests[0].signal.aborted).toBe(true)
    expect(adapter.structuredRequests).toHaveLength(0)
  })

  it('ends quietly when the model call fails after the caller aborted', async () => {
    const caller = new AbortController()
    const adapter = new ScriptedAdapter([[text('First'), stepEnd()]])
    const failing = {
      name: adapter.name,
      generateStructured: adapter.generateStructured.bind(adapter),
      async *streamStep() {
        yield text('First')
        caller.abort()
        throw new Error('This operation was aborted')
      },
    }
    const items = await collect(
      new AgentLoop(failing, { webSearch: false }).chatStream([], 'Hi', noopExecutor, caller.signal)
    )
    expect(items).toEqual(['First'])
  })

  it('still throws model errors when the caller did not abort', async () => {
    const failing = {
      name: 'failing',
      generateStructured: async () => ({}),
      streamStep: (): AsyncIterable<never> => ({
        [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error('network down')) }),
      }),
    }
    await expect(
      collect(new AgentLoop(failing, { webSearch: false }).chatStream([], 'Hi', noopExecutor))
    ).rejects.toThrow('network down')
  })

  it('treats an already aborted caller signal as a cancelled turn', async () => {
    const caller = new AbortController()
    caller.abort()
    const adapter = new ScriptedAdapter([[text('Never'), stepEnd()]])
    const items = await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor, caller.signal))
    expect(items).toEqual([])
    expect(adapter.structuredRequests).toHaveLength(0)
  })
})

describe('AgentLoop tool calls after cancellation', () => {
  it('does not run further tool calls once the caller aborted during a tool', async () => {
    const caller = new AbortController()
    const executeFn: FunctionExecutor = vi.fn().mockImplementation(async () => {
      caller.abort()
      return { result: 'saved' }
    })
    const ignoresSignal = {
      name: 'ignores-signal',
      generateStructured: async () => ({ suggestions: [] }),
      async *streamStep() {
        yield toolCall('get_english_mistakes', {}, 'c1')
        yield toolCall('save_english_mistake', { a: 1 }, 'c2')
        yield stepEnd('tool_calls')
      },
    }
    const items = await collect(
      new AgentLoop(ignoresSignal, { webSearch: false }).chatStream(
        [],
        'Hi',
        executeFn,
        caller.signal
      )
    )
    expect(executeFn).toHaveBeenCalledTimes(1)
    expect(executeFn).toHaveBeenCalledWith('get_english_mistakes', {})
    expect(withoutActivity(items)).toEqual([])
  })
})

describe('AgentLoop multi-step cancellation', () => {
  it('starts no later agent step and no suggestions once the caller aborted during a step', async () => {
    const caller = new AbortController()
    const executeFn: FunctionExecutor = vi.fn().mockImplementation(async () => {
      caller.abort()
      return { mistakes: [] }
    })
    const adapter = new ScriptedAdapter([
      [toolCall('get_english_mistakes', {}, 'c1'), stepEnd('tool_calls')],
      [text('Second step'), stepEnd()],
    ])
    const items = await collect(
      new AgentLoop(adapter, { webSearch: false, maxSteps: 5 }).chatStream(
        [],
        'Hi',
        executeFn,
        caller.signal
      )
    )
    expect(adapter.requests).toHaveLength(1)
    expect(adapter.structuredRequests).toHaveLength(0)
    expect(withoutActivity(items)).toEqual([])
  })
})

describe('AgentLoop activity', () => {
  it('yields activity start and end around a visible tool call', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockResolvedValue({ stories: [] })
    const adapter = new ScriptedAdapter([
      [toolCall('get_hacker_news_briefing', {}, 'c1'), stepEnd('tool_calls')],
      [text('Briefing'), stepEnd()],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'Brief me', executeFn))
    expect(items[0]).toEqual({
      type: 'activity',
      phase: 'start',
      id: 'c1',
      tool: 'get_hacker_news_briefing',
      label: 'Fetching Hacker News front page',
    })
    expect(items[1]).toEqual({
      type: 'activity',
      phase: 'end',
      id: 'c1',
      tool: 'get_hacker_news_briefing',
      label: 'Fetched Hacker News front page',
      status: 'done',
      durationMs: expect.any(Number),
    })
    expect(items[2]).toBe('Briefing')
  })

  it('yields no activity for save_english_mistake', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockResolvedValue({ result: 'saved' })
    const adapter = new ScriptedAdapter([
      [text('Nice!'), toolCall('save_english_mistake', { a: 1 }), stepEnd('tool_calls')],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'I go yesterday', executeFn))
    expect(items).toEqual(['Nice!'])
    expect(executeFn).toHaveBeenCalledTimes(1)
  })

  it('marks the activity as error when the tool returns an error result', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockResolvedValue({ error: 'HN down' })
    const adapter = new ScriptedAdapter([
      [toolCall('get_hacker_news_briefing', {}, 'c1'), stepEnd('tool_calls')],
      [text('Sorry'), stepEnd()],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'Brief me', executeFn))
    expect(items[1]).toMatchObject({ type: 'activity', phase: 'end', status: 'error' })
  })

  it('maps web_search builtin tool events to activity items', async () => {
    const adapter = new ScriptedAdapter([
      [
        { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 's1' },
        { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: 's1' },
        text('Found it'),
        stepEnd(),
      ],
    ])
    const items = await collect(loopWith(adapter, true).chatStream([], 'Search', noopExecutor))
    expect(items.slice(0, 3)).toEqual([
      {
        type: 'activity',
        phase: 'start',
        id: 's1',
        tool: 'web_search',
        label: 'Searching the web',
      },
      {
        type: 'activity',
        phase: 'end',
        id: 's1',
        tool: 'web_search',
        label: 'Searched the web',
        status: 'done',
        durationMs: expect.any(Number),
      },
      'Found it',
    ])
  })

  it('ends a web_search activity still running when the step ends', async () => {
    const adapter = new ScriptedAdapter([
      [
        { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 's1' },
        text('Answer'),
        stepEnd(),
      ],
    ])
    const items = await collect(loopWith(adapter, true).chatStream([], 'Search', noopExecutor))
    expect(items).toContainEqual(
      expect.objectContaining({ type: 'activity', phase: 'end', id: 's1', status: 'done' })
    )
  })

  it('ignores a web_search end without a start', async () => {
    const adapter = new ScriptedAdapter([
      [
        { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: 'x' },
        text('Answer'),
        stepEnd(),
      ],
    ])
    const items = await collect(loopWith(adapter, true).chatStream([], 'Search', noopExecutor))
    expect(items).toEqual(['Answer'])
  })
})

describe('AgentLoop multi-step loop (maxSteps set)', () => {
  function multi(
    adapter: ModelAdapterLike,
    options: { maxSteps?: number; turnDeadlineMs?: number; toolTimeoutMs?: number } = {}
  ): AgentLoop {
    return new AgentLoop(adapter, {
      webSearch: false,
      maxSteps: options.maxSteps ?? 5,
      turnDeadlineMs: options.turnDeadlineMs ?? 90_000,
      toolTimeoutMs: options.toolTimeoutMs ?? 15_000,
    })
  }

  const texts = (items: StreamItem[]) => items.filter((i) => typeof i === 'string')

  it('continues after a step that had both text and a tool call', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockResolvedValue({ mistakes: [] })
    const adapter = new ScriptedAdapter([
      [text('Checking.'), toolCall('get_english_mistakes', {}, 'c1'), stepEnd('tool_calls')],
      [text(' Done.'), stepEnd()],
    ])
    const items = await collect(multi(adapter).chatStream([], 'Hi', executeFn))
    expect(texts(items)).toEqual(['Checking.', ' Done.'])
    expect(adapter.requests).toHaveLength(2)
    expect(executeFn).toHaveBeenCalledWith('get_english_mistakes', {})
  })

  it('runs tool calls of later steps and passes every completed step forward', async () => {
    const executeFn: FunctionExecutor = vi
      .fn()
      .mockResolvedValueOnce({ a: 1 })
      .mockResolvedValueOnce({ b: 2 })
    const adapter = new ScriptedAdapter([
      [toolCall('get_english_mistakes', {}, 'c1'), stepEnd('tool_calls', { data: 's1' })],
      [toolCall('get_hacker_news_briefing', {}, 'c2'), stepEnd('tool_calls', { data: 's2' })],
      [text('Answer'), stepEnd()],
    ])
    await collect(multi(adapter).chatStream([], 'Hi', executeFn))
    expect(executeFn).toHaveBeenCalledTimes(2)
    expect(adapter.requests[2].previousSteps).toEqual([
      {
        providerState: { adapter: 'scripted', data: 's1' },
        results: [{ callId: 'c1', name: 'get_english_mistakes', result: { a: 1 } }],
      },
      {
        providerState: { adapter: 'scripted', data: 's2' },
        results: [{ callId: 'c2', name: 'get_hacker_news_briefing', result: { b: 2 } }],
      },
    ])
  })

  it('stops at the step limit with a notice and does not run the last step calls', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockResolvedValue({ ok: true })
    const loopStep = [toolCall('get_english_mistakes', {}, 'c'), stepEnd('tool_calls')]
    const adapter = new ScriptedAdapter([loopStep, loopStep, loopStep, loopStep])
    const items = await collect(multi(adapter, { maxSteps: 3 }).chatStream([], 'Hi', executeFn))
    expect(adapter.requests).toHaveLength(3)
    expect(executeFn).toHaveBeenCalledTimes(2)
    expect(items[items.length - 1]).toEqual({
      type: 'notice',
      kind: 'step_limit',
      text: 'Stopped after 3 tool steps.',
    })
  })

  it('runs a step calls in parallel and returns one result per call in emission order', async () => {
    let releaseFirst: (() => void) | undefined
    const executeFn: FunctionExecutor = vi.fn().mockImplementation((name: string) => {
      if (name === 'get_english_mistakes') {
        return new Promise((resolve) => {
          releaseFirst = () => resolve({ first: true })
        })
      }
      return Promise.reject(new Error('boom'))
    })
    const adapter = new ScriptedAdapter([
      [
        toolCall('get_english_mistakes', {}, 'c1'),
        toolCall('get_hacker_news_briefing', {}, 'c2'),
        stepEnd('tool_calls'),
      ],
      [text('Answer'), stepEnd()],
    ])
    const done = collect(multi(adapter).chatStream([], 'Hi', executeFn))
    await vi.waitFor(() => expect(executeFn).toHaveBeenCalledTimes(2))
    releaseFirst?.()
    await done
    expect(adapter.requests[1].previousSteps[0].results).toEqual([
      { callId: 'c1', name: 'get_english_mistakes', result: { first: true } },
      { callId: 'c2', name: 'get_hacker_news_briefing', result: { error: 'boom' } },
    ])
  })

  it('gives a tool that runs too long a timeout result', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockReturnValue(new Promise(() => {}))
    const adapter = new ScriptedAdapter([
      [toolCall('get_english_mistakes', {}, 'c1'), stepEnd('tool_calls')],
      [text('Answer'), stepEnd()],
    ])
    await collect(multi(adapter, { toolTimeoutMs: 20 }).chatStream([], 'Hi', executeFn))
    expect(adapter.requests[1].previousSteps[0].results).toEqual([
      { callId: 'c1', name: 'get_english_mistakes', result: { error: 'Tool timed out' } },
    ])
  })

  it('stops at the turn deadline with a notice and no suggestions', async () => {
    const waitsForAbort: ModelAdapterLike = {
      name: 'slow',
      generateStructured: vi.fn().mockResolvedValue({ suggestions: ['x'] }),
      async *streamStep(req) {
        yield text('Partial')
        await new Promise<void>((resolve) =>
          req.signal.addEventListener('abort', () => resolve(), { once: true })
        )
        throw new Error('This operation was aborted')
      },
    }
    const items = await collect(
      multi(waitsForAbort, { turnDeadlineMs: 30 }).chatStream([], 'Hi', noopExecutor)
    )
    expect(items).toEqual([
      'Partial',
      { type: 'notice', kind: 'deadline', text: 'Stopped after 1 s.' },
    ])
    expect(waitsForAbort.generateStructured).not.toHaveBeenCalled()
  })

  it('stops at the turn deadline while tools are still running', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockReturnValue(new Promise(() => {}))
    const adapter = new ScriptedAdapter([
      [toolCall('get_english_mistakes', {}, 'c1'), stepEnd('tool_calls')],
      [text('Never'), stepEnd()],
    ])
    const items = await collect(
      multi(adapter, { turnDeadlineMs: 30 }).chatStream([], 'Hi', executeFn)
    )
    expect(adapter.requests).toHaveLength(1)
    expect(items[items.length - 1]).toMatchObject({ type: 'notice', kind: 'deadline' })
  })

  it('continues after max_tokens when the step had tool calls', async () => {
    const warnSpy = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const adapter = new ScriptedAdapter([
      [toolCall('get_english_mistakes', {}, 'c1'), stepEnd('max_tokens')],
      [text('Answer'), stepEnd()],
    ])
    const items = await collect(multi(adapter).chatStream([], 'Hi', noopExecutor))
    expect(texts(items)).toEqual(['Answer'])
    warnSpy.mockRestore()
  })

  it('ends with the truncation notice when a step without tool calls hits max_tokens', async () => {
    const warnSpy = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const adapter = new ScriptedAdapter([[text('Long'), stepEnd('max_tokens')]])
    const items = await collect(multi(adapter).chatStream([], 'Hi', noopExecutor))
    expect(items[items.length - 1]).toMatchObject({ type: 'notice', kind: 'truncated' })
    warnSpy.mockRestore()
  })

  it('emits activity start when a call arrives and its end after it ran', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockResolvedValue({ stories: [] })
    const adapter = new ScriptedAdapter([
      [toolCall('get_hacker_news_briefing', {}, 'c1'), stepEnd('tool_calls')],
      [text('Briefing'), stepEnd()],
    ])
    const items = await collect(multi(adapter).chatStream([], 'Hi', executeFn))
    expect(items.slice(0, 3)).toEqual([
      expect.objectContaining({ type: 'activity', phase: 'start', id: 'c1' }),
      expect.objectContaining({ type: 'activity', phase: 'end', id: 'c1', status: 'done' }),
      'Briefing',
    ])
  })

  it('still ends quietly when the caller aborts', async () => {
    const caller = new AbortController()
    const adapter = new ScriptedAdapter([[text('First'), text(' second'), stepEnd()]])
    const items: StreamItem[] = []
    for await (const item of multi(adapter).chatStream([], 'Hi', noopExecutor, caller.signal)) {
      items.push(item)
      caller.abort()
    }
    expect(items).toEqual(['First'])
  })

  it('generates suggestions after a completed multi-step answer', async () => {
    const adapter = new ScriptedAdapter(
      [
        [toolCall('get_english_mistakes', {}, 'c1'), stepEnd('tool_calls')],
        [text('Answer'), stepEnd()],
      ],
      async () => ({ suggestions: ['Next'] })
    )
    const items = await collect(multi(adapter).chatStream([], 'Hi', noopExecutor))
    expect(items[items.length - 1]).toEqual({ type: 'suggestions', items: ['Next'] })
  })
})

describe('AgentLoop step limit activities', () => {
  it('ends the activities of calls that were not run at the step limit as error', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockResolvedValue({ ok: true })
    const adapter = new ScriptedAdapter([
      [toolCall('get_english_mistakes', {}, 'c1'), stepEnd('tool_calls')],
      [toolCall('get_english_mistakes', {}, 'c2'), stepEnd('tool_calls')],
    ])
    const items = await collect(
      new AgentLoop(adapter, { webSearch: false, maxSteps: 2 }).chatStream([], 'Hi', executeFn)
    )
    expect(items).toContainEqual(
      expect.objectContaining({ type: 'activity', phase: 'end', id: 'c2', status: 'error' })
    )
    expect(items).toContainEqual(
      expect.objectContaining({ type: 'activity', phase: 'end', id: 'c1', status: 'done' })
    )
  })
})

describe('AgentLoop deadline activities', () => {
  function multi(adapter: ModelAdapterLike): AgentLoop {
    return new AgentLoop(adapter, { webSearch: false, maxSteps: 5, turnDeadlineMs: 30 })
  }

  function endOf(items: StreamItem[], id: string) {
    return items.find(
      (i) => typeof i !== 'string' && i.type === 'activity' && i.phase === 'end' && i.id === id
    )
  }

  it('ends tools still running at the deadline as error before the notice', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockReturnValue(new Promise(() => {}))
    const adapter = new ScriptedAdapter([
      [toolCall('get_english_mistakes', {}, 'c1'), stepEnd('tool_calls')],
    ])
    const items = await collect(multi(adapter).chatStream([], 'Hi', executeFn))
    expect(endOf(items, 'c1')).toMatchObject({ status: 'error' })
    expect(items.indexOf(endOf(items, 'c1')!)).toBeLessThan(items.length - 1)
    expect(items[items.length - 1]).toMatchObject({ type: 'notice', kind: 'deadline' })
  })

  it('ends calls collected in a step the deadline interrupted as error', async () => {
    const waits: ModelAdapterLike = {
      name: 'waits',
      generateStructured: async () => ({}),
      async *streamStep(req) {
        yield toolCall('get_english_mistakes', {}, 'c1')
        await new Promise<void>((resolve) =>
          req.signal.addEventListener('abort', () => resolve(), { once: true })
        )
        throw new Error('This operation was aborted')
      },
    }
    const items = await collect(multi(waits).chatStream([], 'Hi', noopExecutor))
    expect(endOf(items, 'c1')).toMatchObject({ status: 'error' })
  })

  it('ends a web search the deadline interrupted as error', async () => {
    const waits: ModelAdapterLike = {
      name: 'waits',
      generateStructured: async () => ({}),
      async *streamStep(req) {
        yield { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 's1' }
        await new Promise<void>((resolve) =>
          req.signal.addEventListener('abort', () => resolve(), { once: true })
        )
      },
    }
    const items = await collect(multi(waits).chatStream([], 'Hi', noopExecutor))
    expect(endOf(items, 's1')).toMatchObject({ status: 'error' })
  })
})

describe('AgentLoop reasoning and sources', () => {
  it('requests reasoning summaries only when the option is on', async () => {
    const on = new ScriptedAdapter([[text('a'), stepEnd()]])
    await collect(
      new AgentLoop(on, { webSearch: false, reasoning: true }).chatStream([], 'Hi', noopExecutor)
    )
    expect(on.requests[0].reasoning).toEqual({ summaries: true })
    const off = new ScriptedAdapter([[text('a'), stepEnd()]])
    await collect(loopWith(off).chatStream([], 'Hi', noopExecutor))
    expect(off.requests[0].reasoning).toEqual({ summaries: false })
  })

  it('yields reasoning items and keeps them out of the reply', async () => {
    const adapter = new ScriptedAdapter([
      [{ type: 'reasoning.delta', text: '**Plan** first' }, text('Answer'), stepEnd()],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    expect(items).toEqual([{ type: 'reasoning', text: '**Plan** first' }, 'Answer'])
    expect(adapter.structuredRequests[0].prompt).toContain('Assistant: Answer')
    expect(adapter.structuredRequests[0].prompt).not.toContain('Plan')
  })

  it('yields a sources item with deduplicated http(s) sources, at most 20', async () => {
    const many = Array.from({ length: 25 }, (_, i) => ({
      title: `Site ${i}`,
      url: `https://example.com/${i}`,
    }))
    const adapter = new ScriptedAdapter([
      [
        text('Grounded'),
        {
          type: 'citations',
          queries: ['q'],
          sources: [
            { title: 'Dup', url: 'https://example.com/0' },
            { title: 'Bad', url: 'javascript:alert(1)' },
            ...many,
          ],
          attribution: { provider: 'google', html: '<div>s</div>' },
        },
        stepEnd(),
      ],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    const sources = items.find((i) => typeof i !== 'string' && i.type === 'sources')
    expect(sources).toMatchObject({
      type: 'sources',
      queries: ['q'],
      attribution: { provider: 'google', html: '<div>s</div>' },
    })
    if (typeof sources === 'string' || sources?.type !== 'sources') throw new Error('no sources')
    expect(sources.sources).toHaveLength(20)
    expect(sources.sources[0]).toEqual({ title: 'Dup', url: 'https://example.com/0' })
    expect(sources.sources.map((s) => s.url)).not.toContain('javascript:alert(1)')
  })

  it('skips a citations event without usable sources or queries', async () => {
    const adapter = new ScriptedAdapter([
      [text('A'), { type: 'citations', sources: [{ title: 'x', url: 'ftp://x' }] }, stepEnd()],
    ])
    const items = await collect(loopWith(adapter).chatStream([], 'Hi', noopExecutor))
    expect(items).toEqual(['A'])
  })
})
