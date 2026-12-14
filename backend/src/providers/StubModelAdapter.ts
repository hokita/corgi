import type { ModelAdapter, StepEvent, StepRequest } from '../core/model'

const SLOW_PREFIX = '/slow'
const SEARCH_PREFIX = '/search'
const TRUNCATE_PREFIX = '/truncate'
const MULTI_PREFIX = '/multi'
const LOOP_PREFIX = '/loop'
const STALL_PREFIX = '/stall'
const THINK_PREFIX = '/think'
const GROUNDED_PREFIX = '/grounded'
const STUB_SEARCH_SUGGESTIONS =
  '<style>body{margin:0;font-family:Arial,sans-serif}' +
  '.w{display:flex;gap:8px;align-items:center;overflow-x:auto;padding:8px 2px}' +
  '.g{font-weight:bold;color:#4285f4}' +
  '.c{border:1px solid #dadce0;border-radius:16px;padding:6px 12px;font-size:13px;' +
  'color:#3c4043;text-decoration:none;white-space:nowrap}</style>' +
  '<div class="w"><span class="g">Google</span>' +
  '<a class="c" href="https://www.google.com/search?q=tokyo+rent+2026">tokyo rent 2026</a>' +
  '<a class="c" href="https://www.google.com/search?q=osaka+rent+2026">osaka rent 2026</a></div>'
const SEARCH_DELAY_MS = 600
const SLOW_CHUNKS = 50
const SLOW_CHUNK_DELAY_MS = 200

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class StubModelAdapter implements ModelAdapter {
  readonly name = 'stub'

  async *streamStep(req: StepRequest): AsyncIterable<StepEvent> {
    if (req.userMessage.startsWith(SLOW_PREFIX)) {
      yield* this.slowReply(req.signal)
      return
    }
    if (req.userMessage.startsWith(SEARCH_PREFIX)) {
      yield { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 'stub-search' }
      await delay(SEARCH_DELAY_MS)
      yield { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: 'stub-search' }
      yield { type: 'text.delta', text: 'Here is what I found on the web.' }
      yield this.end()
      return
    }
    if (req.userMessage.startsWith(MULTI_PREFIX)) {
      yield* this.multiStep(req.previousSteps.length)
      return
    }
    if (req.userMessage.startsWith(LOOP_PREFIX)) {
      yield this.mistakesCall(req.previousSteps.length)
      yield this.end('tool_calls')
      return
    }
    if (req.userMessage.startsWith(STALL_PREFIX)) {
      yield { type: 'text.delta', text: 'Working on it' }
      await new Promise<void>((resolve) =>
        req.signal.addEventListener('abort', () => resolve(), { once: true })
      )
      return
    }
    if (req.userMessage.startsWith(THINK_PREFIX)) {
      if (req.reasoning?.summaries) {
        yield { type: 'reasoning.delta', text: '**Weighing the question** I compare the options ' }
        yield { type: 'reasoning.delta', text: 'and pick the clearest explanation.' }
      }
      yield { type: 'text.delta', text: 'Here is my considered answer.' }
      yield this.end()
      return
    }
    if (req.userMessage.startsWith(GROUNDED_PREFIX)) {
      yield { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 'stub-grounded' }
      yield { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: 'stub-grounded' }
      yield { type: 'text.delta', text: 'Rents rose in both cities, faster in Tokyo.' }
      yield {
        type: 'citations',
        queries: ['tokyo rent 2026', 'osaka rent 2026'],
        sources: [
          { title: 'Rent report 2026', url: 'https://example.com/rent', domain: 'example.com' },
          { title: 'news.example', url: 'https://news.example/osaka' },
        ],
        attribution: { provider: 'google', html: STUB_SEARCH_SUGGESTIONS },
      }
      yield this.end()
      return
    }
    if (req.userMessage.startsWith(TRUNCATE_PREFIX)) {
      yield { type: 'text.delta', text: 'This reply was cut short' }
      yield this.end('max_tokens')
      return
    }
    yield { type: 'text.delta', text: 'This ' }
    yield { type: 'text.delta', text: 'is a stub reply.' }
    yield this.end()
  }

  async generateStructured(): Promise<unknown> {
    return { suggestions: [] }
  }

  private async *multiStep(step: number): AsyncIterable<StepEvent> {
    if (step === 0) {
      yield { type: 'text.delta', text: 'Let me check your saved mistakes.' }
      yield this.mistakesCall(step)
      yield this.end('tool_calls')
      return
    }
    yield { type: 'text.delta', text: ' Here is the follow-up answer.' }
    yield this.end()
  }

  private mistakesCall(step: number): StepEvent {
    return {
      type: 'tool_call',
      call: { callId: `stub-c${step}`, name: 'get_english_mistakes', args: {} },
    }
  }

  private async *slowReply(signal: AbortSignal): AsyncIterable<StepEvent> {
    yield { type: 'text.delta', text: 'Slow reply started.' }
    for (let i = 0; i < SLOW_CHUNKS; i++) {
      await delay(SLOW_CHUNK_DELAY_MS)
      if (signal.aborted) return
      yield { type: 'text.delta', text: ' More.' }
    }
    yield this.end()
  }

  private end(reason: 'complete' | 'max_tokens' | 'tool_calls' = 'complete'): StepEvent {
    return {
      type: 'step.end',
      reason,
      providerState: { adapter: this.name, data: null },
    }
  }
}
