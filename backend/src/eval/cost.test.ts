import { describe, expect, it } from 'vitest'
import { estimateUsd, turnCostUsd } from './cost'
import type { GenuiTurnLine } from './summarize'

function line(inputTokens: number, outputTokens: number, reasoningTokens: number): GenuiTurnLine {
  return {
    event: 'genui.turn',
    mode: 'openui',
    requestedMode: 'openui',
    effectiveMode: 'openui',
    steps: 1,
    inputTokens,
    outputTokens,
    reasoningTokens,
    firstTextMs: null,
    firstUiMs: null,
    totalMs: 0,
    toolRenderCalls: 0,
    toolInvalidCalls: 0,
    blocks: 0,
    rendered: 0,
    fallbacks: 0,
    failureCodes: [],
    overflow: 0,
    nearMissFences: 0,
  }
}

describe('turnCostUsd', () => {
  it('prices input at $1.50 and output plus thinking at $7.50 per million tokens', () => {
    expect(turnCostUsd('openui', line(1_000_000, 0, 0))).toBeCloseTo(1.5)
    expect(turnCostUsd('openui', line(0, 1_000_000, 1_000_000))).toBeCloseTo(15)
    expect(turnCostUsd('openui', line(4000, 600, 2500))).toBeCloseTo(0.02925)
  })

  it('adds the high per-turn rate for each step that never reported usage', () => {
    expect(turnCostUsd('openui', { ...line(4000, 600, 2500), unpricedSteps: 2 })).toBeCloseTo(
      0.02925 + 2 * 0.0558
    )
  })

  it('adds the suggestion call at the same rates, or the high rate when its usage is missing', () => {
    const answer = line(4000, 600, 2500)
    expect(turnCostUsd('openui', answer, { input: 1000, output: 100 })).toBeCloseTo(
      0.02925 + 0.0015 + 0.00075
    )
    expect(turnCostUsd('openui', answer, null)).toBeCloseTo(0.02925 + 0.0558)
    expect(turnCostUsd('openui', answer, undefined)).toBeCloseTo(0.02925)
  })

  it('prices a turn without metrics at the high per-turn rate of its mode', () => {
    expect(turnCostUsd('openui', null)).toBe(0.0558)
    expect(turnCostUsd('tools', null)).toBe(0.0524)
  })
})

describe('estimateUsd', () => {
  it('sums the R1d median and p95 per-turn cost of each mode', () => {
    const estimate = estimateUsd(['tools', 'openui', 'a2ui'], 33)
    expect(estimate.expected).toBeCloseTo(33 * (0.0337 + 0.0319 + 0.0336))
    expect(estimate.high).toBeCloseTo(33 * (0.0524 + 0.0558 + 0.0559))
  })

  it('is zero when nothing runs', () => {
    expect(estimateUsd(['openui'], 0)).toEqual({ expected: 0, high: 0 })
  })
})
