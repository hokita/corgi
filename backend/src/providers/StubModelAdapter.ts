import type { ModelAdapter, StepEvent, StepRequest } from '../core/model'

const SLOW_PREFIX = '/slow'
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
    yield { type: 'text.delta', text: 'This ' }
    yield { type: 'text.delta', text: 'is a stub reply.' }
    yield this.end()
  }

  async generateStructured(): Promise<unknown> {
    return { suggestions: [] }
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

  private end(): StepEvent {
    return {
      type: 'step.end',
      reason: 'complete',
      providerState: { adapter: this.name, data: null },
    }
  }
}
