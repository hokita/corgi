import type { ModelAdapter, StepEvent } from '../core/model'

export class StubModelAdapter implements ModelAdapter {
  readonly name = 'stub'

  async *streamStep(): AsyncIterable<StepEvent> {
    yield { type: 'text.delta', text: 'This ' }
    yield { type: 'text.delta', text: 'is a stub reply.' }
    yield {
      type: 'step.end',
      reason: 'complete',
      providerState: { adapter: this.name, data: null },
    }
  }

  async generateStructured(): Promise<unknown> {
    return { suggestions: [] }
  }
}
