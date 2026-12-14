import { describe, it, expect } from 'vitest'
import type { StepEvent } from '../core/model'
import { StubModelAdapter } from './StubModelAdapter'

const request = {
  system: '',
  history: [],
  userMessage: 'Hi',
  previousSteps: [],
  tools: [],
  builtinTools: [],
  maxOutputTokens: 1,
  signal: new AbortController().signal,
}

describe('StubModelAdapter', () => {
  it('streams the stub reply and completes the step', async () => {
    const events: StepEvent[] = []
    for await (const e of new StubModelAdapter().streamStep(request)) events.push(e)
    expect(events).toEqual([
      { type: 'text.delta', text: 'This ' },
      { type: 'text.delta', text: 'is a stub reply.' },
      { type: 'step.end', reason: 'complete', providerState: { adapter: 'stub', data: null } },
    ])
  })

  it('returns no suggestions', async () => {
    const value = await new StubModelAdapter().generateStructured({
      purpose: 'suggestions',
      prompt: 'P',
      schema: { type: 'object' },
    })
    expect(value).toEqual({ suggestions: [] })
  })
})
