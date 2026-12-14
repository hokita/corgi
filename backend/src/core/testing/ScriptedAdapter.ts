import type {
  ModelAdapter,
  ProviderState,
  StepEvent,
  StepRequest,
  StopReason,
  StructuredRequest,
  Usage,
} from '../model'

type StructuredResponder = (req: StructuredRequest) => Promise<unknown>

export class ScriptedAdapter implements ModelAdapter {
  readonly name = 'scripted'
  readonly requests: StepRequest[] = []
  readonly structuredRequests: StructuredRequest[] = []
  yielded = 0

  constructor(
    private readonly steps: StepEvent[][],
    private readonly structured: StructuredResponder = async () => ({ suggestions: [] })
  ) {}

  async *streamStep(req: StepRequest): AsyncIterable<StepEvent> {
    this.requests.push(req)
    const events = this.steps[this.requests.length - 1] ?? []
    for (const event of events) {
      if (req.signal.aborted) return
      this.yielded++
      yield event
    }
  }

  generateStructured(req: StructuredRequest): Promise<unknown> {
    this.structuredRequests.push(req)
    return this.structured(req)
  }
}

export function text(value: string): StepEvent {
  return { type: 'text.delta', text: value }
}

export function toolCall(name: string, args: unknown = {}, callId = `call-${name}`): StepEvent {
  return { type: 'tool_call', call: { callId, name, args } }
}

export function stepEnd(
  reason: StopReason = 'complete',
  options: { data?: unknown; usage?: Usage; stopReason?: string } = {}
): StepEvent {
  const providerState: ProviderState = { adapter: 'scripted', data: options.data ?? null }
  return {
    type: 'step.end',
    reason,
    providerState,
    ...(options.usage && { usage: options.usage }),
    ...(options.stopReason && { raw: { stopReason: options.stopReason } }),
  }
}
