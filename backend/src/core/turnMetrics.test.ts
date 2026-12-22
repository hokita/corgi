import { describe, expect, it } from 'vitest'
import { TurnMetrics } from './turnMetrics'

function clock(...times: number[]): () => number {
  let i = 0
  return () => times[Math.min(i++, times.length - 1)]
}

describe('TurnMetrics', () => {
  it('reports a turn with no steps', () => {
    const metrics = new TurnMetrics('tools', clock(1000, 1250))
    expect(JSON.parse(metrics.line())).toEqual({
      event: 'genui.turn',
      mode: 'tools',
      steps: 0,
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
    })
  })

  it('sums usage over steps and treats missing counts as zero', () => {
    const metrics = new TurnMetrics('openui', clock(0))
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

  it('keeps only the first text and first ui times', () => {
    const metrics = new TurnMetrics('tools', clock(1000, 1100, 1200, 1500))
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
    const metrics = new TurnMetrics('tools', clock(0))
    metrics.toolRender(true)
    metrics.toolRender(false)
    metrics.toolRender(false)
    expect(JSON.parse(metrics.line())).toMatchObject({ toolRenderCalls: 3, toolInvalidCalls: 2 })
  })

  it('counts blocks, rendered components, fallbacks and their failure codes', () => {
    const metrics = new TurnMetrics('openui', clock(0))
    metrics.block({ items: [], rendered: 2 })
    metrics.block({ items: [], rendered: 0, failure: 'syntax' })
    metrics.block({ items: [], rendered: 1, failure: 'refused' })
    expect(JSON.parse(metrics.line())).toMatchObject({
      blocks: 3,
      rendered: 3,
      fallbacks: 2,
      failureCodes: ['syntax', 'refused'],
    })
  })
})
