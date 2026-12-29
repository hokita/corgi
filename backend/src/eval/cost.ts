import type { OutputMode } from '../ui/outputMode'
import type { Usage } from '../core/model'
import type { EvalModels } from './runModels'
import type { GenuiTurnLine } from './summarize'

interface Price {
  inputUsdPerM: number
  outputUsdPerM: number
}

const MODEL_PRICES = new Map<string, Price>([
  ['gemini-3.6-flash', { inputUsdPerM: 1.5, outputUsdPerM: 7.5 }],
  ['gemini-3.8-flash', { inputUsdPerM: 1.5, outputUsdPerM: 7.5 }],
  ['gemini-helium', { inputUsdPerM: 1.5, outputUsdPerM: 7.5 }],
  ['gemini-3.5-flash-lite', { inputUsdPerM: 0.3, outputUsdPerM: 2.5 }],
  ['gemini-2.5-flash-lite', { inputUsdPerM: 0.1, outputUsdPerM: 0.4 }],
])

const R1D_MODEL = 'gemini-3.6-flash'

interface TurnRate {
  expected: number
  high: number
}

const R1D_TURN_USD: Record<OutputMode, TurnRate> = {
  tools: { expected: 0.0337, high: 0.0524 },
  openui: { expected: 0.0319, high: 0.0558 },
  a2ui: { expected: 0.0336, high: 0.0559 },
}

export function hasPrice(model: string): boolean {
  return MODEL_PRICES.has(model)
}

function modelPrice(model: string): Price {
  const price = MODEL_PRICES.get(model)
  if (price === undefined) {
    throw new Error(`${model} has no price in MODEL_PRICES (backend/src/eval/cost.ts)`)
  }
  return price
}

function dollars(usd: number): string {
  return `$${usd.toFixed(2)}`
}

export function priceText(model: string): string {
  const price = modelPrice(model)
  return `${model} at ${dollars(price.inputUsdPerM)} / ${dollars(price.outputUsdPerM)} per 1M tokens`
}

export function tokensUsd(model: string, input: number, output: number): number {
  const price = modelPrice(model)
  return (input * price.inputUsdPerM + output * price.outputUsdPerM) / 1_000_000
}

export function usageUsd(model: string, usage: Usage): number {
  return tokensUsd(model, usage.input ?? 0, (usage.output ?? 0) + (usage.reasoning ?? 0))
}

function r1dPriceRatio(model: string): number {
  const price = modelPrice(model)
  const r1d = modelPrice(R1D_MODEL)
  return Math.max(price.inputUsdPerM / r1d.inputUsdPerM, price.outputUsdPerM / r1d.outputUsdPerM)
}

function turnPricingModel(models: EvalModels): string {
  return r1dPriceRatio(models.suggestions) > r1dPriceRatio(models.chat)
    ? models.suggestions
    : models.chat
}

function turnRate(models: EvalModels, mode: OutputMode): TurnRate {
  const ratio = r1dPriceRatio(turnPricingModel(models))
  return { expected: R1D_TURN_USD[mode].expected * ratio, high: R1D_TURN_USD[mode].high * ratio }
}

function suggestionUsd(model: string, usage: Usage | null | undefined, high: number): number {
  if (usage === undefined) return 0
  if (usage === null) return high
  return usageUsd(model, usage)
}

export function turnCostUsd(
  models: EvalModels,
  mode: OutputMode,
  metrics: GenuiTurnLine | null,
  suggestionUsage?: Usage | null
): number {
  const { high } = turnRate(models, mode)
  const answer = metrics
    ? tokensUsd(models.chat, metrics.inputTokens, metrics.outputTokens + metrics.reasoningTokens) +
      (metrics.unpricedSteps ?? 0) * high
    : high
  return answer + suggestionUsd(models.suggestions, suggestionUsage, high)
}

export function estimateUsd(
  models: EvalModels,
  modes: OutputMode[],
  turnsPerMode: number
): TurnRate {
  return modes.reduce(
    (sum, mode) => {
      const rate = turnRate(models, mode)
      return {
        expected: sum.expected + turnsPerMode * rate.expected,
        high: sum.high + turnsPerMode * rate.high,
      }
    },
    { expected: 0, high: 0 }
  )
}

export function turnBasis(models: EvalModels): string {
  const priced = `R1d per-turn median and p95, ${priceText(turnPricingModel(models))}`
  return models.chat === R1D_MODEL
    ? priced
    : `${priced}; R1d measured tokens per turn on ${R1D_MODEL}, ${models.chat} may use more`
}
