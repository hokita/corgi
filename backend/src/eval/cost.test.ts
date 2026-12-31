import { describe, expect, it } from 'vitest'
import { DEFAULT_GEMINI_MODELS } from '../providers/gemini/config'
import { estimateUsd, hasPrice, priceText, tokensUsd, turnBasis, turnCostUsd } from './cost'
import type { EvalModels } from './runModels'
import type { GenuiTurnLine } from './summarize'

const defaults: EvalModels = {
  chat: DEFAULT_GEMINI_MODELS.chat,
  suggestions: DEFAULT_GEMINI_MODELS.suggestions,
}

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

describe('standard paid-tier prices from ai.google.dev/gemini-api/docs/pricing, checked 2026-12-29', () => {
  it.each([
    ['gemini-3.6-flash', '$1.50 / $7.50'],
    ['gemini-3.8-flash', '$1.50 / $7.50'],
    ['gemini-helium', '$1.50 / $7.50'],
    ['gemini-3.5-flash-lite', '$0.30 / $2.50'],
    ['gemini-2.5-flash-lite', '$0.10 / $0.40'],
  ])('%s costs %s per 1M input / output tokens', (model, price) => {
    expect(priceText(model)).toBe(`${model} at ${price} per 1M tokens`)
  })

  it('prices every production default model', () => {
    expect(Object.values(DEFAULT_GEMINI_MODELS).filter((model) => !hasPrice(model))).toEqual([])
  })

  it('knows no price for a model missing from the table', () => {
    expect(hasPrice('gemini-3.1-pro-preview')).toBe(false)
    expect(() => tokensUsd('gemini-3.1-pro-preview', 1, 1)).toThrow(
      'gemini-3.1-pro-preview has no price in MODEL_PRICES (backend/src/eval/cost.ts)'
    )
  })
})

describe('tokensUsd', () => {
  it('prices input and output at the rate of the model that ran', () => {
    expect(tokensUsd('gemini-3.6-flash', 1_000_000, 1_000_000)).toBeCloseTo(9)
    expect(tokensUsd('gemini-3.5-flash-lite', 1_000_000, 1_000_000)).toBeCloseTo(2.8)
  })
})

describe('turnCostUsd', () => {
  it('prices input at $1.50 and output plus thinking at $7.50 per million tokens on gemini-3.6-flash', () => {
    expect(turnCostUsd(defaults, 'openui', line(1_000_000, 0, 0))).toBeCloseTo(1.5)
    expect(turnCostUsd(defaults, 'openui', line(0, 1_000_000, 1_000_000))).toBeCloseTo(15)
    expect(turnCostUsd(defaults, 'openui', line(4000, 600, 2500))).toBeCloseTo(0.02925)
  })

  it('prices the answer at the chat model rate', () => {
    const lite = { chat: 'gemini-3.5-flash-lite', suggestions: 'gemini-2.5-flash-lite' }
    expect(turnCostUsd(lite, 'openui', line(1_000_000, 1_000_000, 0))).toBeCloseTo(2.8)
  })

  it('adds the high per-turn rate for each step that never reported usage', () => {
    expect(
      turnCostUsd(defaults, 'openui', { ...line(4000, 600, 2500), unpricedSteps: 2 })
    ).toBeCloseTo(0.02925 + 2 * 0.0558)
  })

  it('adds the suggestion call at the suggestion model rate, or the high rate when its usage is missing', () => {
    const answer = line(4000, 600, 2500)
    expect(turnCostUsd(defaults, 'openui', answer, { input: 1000, output: 100 })).toBeCloseTo(
      0.02925 + 0.0001 + 0.00004
    )
    expect(turnCostUsd(defaults, 'openui', answer, null)).toBeCloseTo(0.02925 + 0.0558)
    expect(turnCostUsd(defaults, 'openui', answer, undefined)).toBeCloseTo(0.02925)
  })

  it('prices a turn without metrics at the high per-turn rate of its mode', () => {
    expect(turnCostUsd(defaults, 'openui', null)).toBe(0.0558)
    expect(turnCostUsd(defaults, 'tools', null)).toBe(0.0524)
  })
})

describe('estimateUsd', () => {
  it('sums the R1d median and p95 per-turn cost of each mode on the default models', () => {
    const estimate = estimateUsd(defaults, ['tools', 'openui', 'a2ui'], 33)
    expect(estimate.expected).toBeCloseTo(33 * (0.0337 + 0.0319 + 0.0336))
    expect(estimate.high).toBeCloseTo(33 * (0.0524 + 0.0558 + 0.0559))
  })

  it('scales the R1d rates by the larger input or output price ratio of the dearest model', () => {
    const lite = { chat: 'gemini-3.5-flash-lite', suggestions: 'gemini-2.5-flash-lite' }
    expect(estimateUsd(lite, ['tools'], 1).high).toBeCloseTo(0.0524 * (2.5 / 7.5))
    const dearSuggestions = { chat: 'gemini-2.5-flash-lite', suggestions: 'gemini-helium' }
    expect(estimateUsd(dearSuggestions, ['tools'], 1).high).toBeCloseTo(0.0524)
  })

  it('is zero when nothing runs', () => {
    expect(estimateUsd(defaults, ['openui'], 0)).toEqual({ expected: 0, high: 0 })
  })
})

describe('turnBasis', () => {
  it('names the rate the R1d medians are priced at', () => {
    expect(turnBasis({ chat: 'gemini-3.6-flash', suggestions: 'gemini-2.5-flash-lite' })).toBe(
      'R1d per-turn median and p95, gemini-3.6-flash at $1.50 / $7.50 per 1M tokens'
    )
  })

  it('says when the chat model is not the one R1d measured tokens on', () => {
    expect(turnBasis({ chat: 'gemini-helium', suggestions: 'gemini-2.5-flash-lite' })).toBe(
      'R1d per-turn median and p95, gemini-helium at $1.50 / $7.50 per 1M tokens; R1d measured tokens per turn on gemini-3.6-flash, gemini-helium may use more'
    )
  })
})
