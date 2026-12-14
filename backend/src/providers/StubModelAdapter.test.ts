import { describe, it, expect, vi } from 'vitest'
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

describe('StubModelAdapter slow mode', () => {
  it('streams a long reply for messages starting with /slow and stops when aborted', async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const events: StepEvent[] = []
    const done = (async () => {
      for await (const e of new StubModelAdapter().streamStep({
        ...request,
        userMessage: '/slow hello',
        signal: controller.signal,
      })) {
        events.push(e)
      }
    })()
    await vi.advanceTimersByTimeAsync(450)
    controller.abort()
    await vi.advanceTimersByTimeAsync(1000)
    await done
    vi.useRealTimers()
    const texts = events.flatMap((e) => (e.type === 'text.delta' ? [e.text] : []))
    expect(texts[0]).toBe('Slow reply started.')
    expect(texts.length).toBeGreaterThan(1)
    expect(texts.length).toBeLessThan(10)
    expect(events.some((e) => e.type === 'step.end')).toBe(false)
  })
})

describe('StubModelAdapter scripted turns', () => {
  async function eventsFor(userMessage: string): Promise<StepEvent[]> {
    const events: StepEvent[] = []
    for await (const e of new StubModelAdapter().streamStep({ ...request, userMessage })) {
      events.push(e)
    }
    return events
  }

  it('reports a web search before answering messages starting with /search', async () => {
    const events = await eventsFor('/search rent')
    expect(events.map((e) => e.type)).toEqual([
      'builtin_tool',
      'builtin_tool',
      'text.delta',
      'step.end',
    ])
    expect(events[0]).toEqual({
      type: 'builtin_tool',
      tool: 'web_search',
      phase: 'start',
      callId: 'stub-search',
    })
  })

  it('ends with max_tokens for messages starting with /truncate', async () => {
    const events = await eventsFor('/truncate please')
    expect(events[0]).toEqual({ type: 'text.delta', text: 'This reply was cut short' })
    expect(events[events.length - 1]).toMatchObject({ type: 'step.end', reason: 'max_tokens' })
  })
})
