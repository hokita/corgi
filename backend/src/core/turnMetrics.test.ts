import { describe, expect, it } from 'vitest'
import { TurnMetrics } from './turnMetrics'

function clock(...times: number[]): () => number {
  let i = 0
  return () => times[Math.min(i++, times.length - 1)]
}

describe('TurnMetrics', () => {
  it('reports a turn with no steps', () => {
    const metrics = new TurnMetrics('tools', 'tools', clock(1000, 1250))
    expect(JSON.parse(metrics.line())).toEqual({
      event: 'genui.turn',
      mode: 'tools',
      requestedMode: 'tools',
      effectiveMode: 'tools',
      steps: 0,
      unpricedSteps: 0,
      inputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      firstTextMs: null,
      firstUiMs: null,
      totalMs: 250,
      toolRenderCalls: 0,
      toolInvalidCalls: 0,
      blocks: 0,
      rendered: 0,
      fallbacks: 0,
      failureCodes: [],
      partialFailures: 0,
      overflow: 0,
      nearMissFences: 0,
    })
  })

  it('sums usage over steps and treats missing counts as zero', () => {
    const metrics = new TurnMetrics('openui', 'openui', clock(0))
    metrics.step({ input: 100, output: 20, reasoning: 5 })
    metrics.step({ input: 150 })
    metrics.step()
    const line = JSON.parse(metrics.line())
    expect(line).toMatchObject({
      mode: 'openui',
      steps: 3,
      inputTokens: 250,
      outputTokens: 20,
      reasoningTokens: 5,
    })
  })

  it('counts steps that started but never reported usage as unpriced', () => {
    const metrics = new TurnMetrics('openui', 'openui', clock(0))
    metrics.stepStarted()
    metrics.step({ input: 100 })
    metrics.stepStarted()
    metrics.step()
    metrics.stepStarted()
    expect(JSON.parse(metrics.line())).toMatchObject({ steps: 2, unpricedSteps: 2 })
  })

  it('keeps only the first text and first ui times', () => {
    const metrics = new TurnMetrics('tools', 'tools', clock(1000, 1100, 1200, 1500))
    metrics.firstText()
    metrics.firstUi()
    metrics.firstText()
    metrics.firstUi()
    expect(JSON.parse(metrics.line())).toMatchObject({
      firstTextMs: 100,
      firstUiMs: 200,
      totalMs: 500,
    })
  })

  it('counts render tool calls and the invalid ones', () => {
    const metrics = new TurnMetrics('tools', 'tools', clock(0))
    metrics.toolRender(true)
    metrics.toolRender(false)
    metrics.toolRender(false)
    expect(JSON.parse(metrics.line())).toMatchObject({ toolRenderCalls: 3, toolInvalidCalls: 2 })
  })

  it('counts blocks, rendered components, fallbacks and their failure codes', () => {
    const metrics = new TurnMetrics('openui', 'openui', clock(0))
    metrics.block({ rendered: 2, failures: [], overflow: 0, componentFailures: [] })
    metrics.block({ rendered: 0, failures: ['syntax'], overflow: 0, componentFailures: [] })
    metrics.block({ rendered: 1, failures: ['refused'], overflow: 0, componentFailures: [] })
    expect(JSON.parse(metrics.line())).toMatchObject({
      blocks: 3,
      rendered: 3,
      fallbacks: 2,
      failureCodes: ['syntax', 'refused'],
    })
  })

  it('line has requestedMode and effectiveMode, and mode is the effective one', () => {
    const metrics = new TurnMetrics('openui', 'tools', clock(0))
    expect(JSON.parse(metrics.line())).toMatchObject({
      mode: 'tools',
      requestedMode: 'openui',
      effectiveMode: 'tools',
    })
  })

  it('records every failure code of a block but counts the block as one fallback', () => {
    const metrics = new TurnMetrics('a2ui', 'a2ui', clock(0))
    metrics.block({
      rendered: 1,
      failures: ['invalid', 'invalid'],
      overflow: 0,
      componentFailures: [],
    })
    expect(JSON.parse(metrics.line())).toMatchObject({
      blocks: 1,
      fallbacks: 1,
      failureCodes: ['invalid', 'invalid'],
    })
  })

  it('counts components shown as text because the message was full', () => {
    const metrics = new TurnMetrics('openui', 'openui', clock(0))
    metrics.block({ rendered: 4, failures: [], overflow: 2, componentFailures: [] })
    metrics.overflow()
    expect(JSON.parse(metrics.line())).toMatchObject({ rendered: 4, overflow: 3, fallbacks: 0 })
  })

  it('counts near-miss fences', () => {
    const metrics = new TurnMetrics('openui', 'openui', clock(0))
    metrics.nearMiss(2)
    metrics.nearMiss(0)
    metrics.nearMiss(1)
    expect(JSON.parse(metrics.line())).toMatchObject({ nearMissFences: 3 })
  })

  it('emits one genui.block_failure line per failure with the effective mode', () => {
    const metrics = new TurnMetrics('openui', 'openui', clock(0))
    metrics.block({ rendered: 0, failures: ['syntax'], overflow: 0, componentFailures: [] })
    metrics.block({
      rendered: 0,
      failures: ['invalid', 'refused'],
      overflow: 0,
      componentFailures: [],
    })
    expect(metrics.failureLines().map((line) => JSON.parse(line))).toEqual([
      { event: 'genui.block_failure', mode: 'openui', code: 'syntax' },
      { event: 'genui.block_failure', mode: 'openui', code: 'invalid' },
      { event: 'genui.block_failure', mode: 'openui', code: 'refused' },
    ])
  })

  it('counts a component that failed inside a rendered block as a partial failure, not a fallback', () => {
    const metrics = new TurnMetrics('a2ui', 'a2ui', clock(0))
    metrics.block({
      rendered: 1,
      failures: [],
      overflow: 0,
      componentFailures: [
        { component: 'Diagram', rule: 'diagram.unique_ids', path: 'nodes.1.id' },
        { component: 'Flashcards', rule: 'flashcards.front_length' },
      ],
    })
    expect(JSON.parse(metrics.line())).toMatchObject({
      blocks: 1,
      rendered: 1,
      fallbacks: 0,
      failureCodes: [],
      partialFailures: 2,
    })
    expect(metrics.failureLines().map((line) => JSON.parse(line))).toEqual([
      {
        event: 'genui.block_failure',
        mode: 'a2ui',
        code: 'component_invalid',
        component: 'Diagram',
        rule: 'diagram.unique_ids',
        path: 'nodes.1.id',
      },
      {
        event: 'genui.block_failure',
        mode: 'a2ui',
        code: 'component_invalid',
        component: 'Flashcards',
        rule: 'flashcards.front_length',
      },
    ])
  })

  it('emits no failure lines for a clean turn', () => {
    expect(new TurnMetrics('tools', 'tools', clock(0)).failureLines()).toEqual([])
  })
})
