import type { OutputMode } from '../ui/outputMode'
import type { Usage } from '../core/model'
import type { GenuiTurnLine } from './summarize'

const USD_PER_INPUT_TOKEN = 1.5 / 1_000_000
const USD_PER_OUTPUT_TOKEN = 7.5 / 1_000_000

interface TurnRate {
  expected: number
  high: number
}

const R1D_TURN_USD: Record<OutputMode, TurnRate> = {
  tools: { expected: 0.0337, high: 0.0524 },
  openui: { expected: 0.0319, high: 0.0558 },
  a2ui: { expected: 0.0336, high: 0.0559 },
}

export function tokensUsd(input: number, output: number): number {
  return input * USD_PER_INPUT_TOKEN + output * USD_PER_OUTPUT_TOKEN
}

function suggestionUsd(usage: Usage | null | undefined, high: number): number {
  if (usage === undefined) return 0
  if (usage === null) return high
  return tokensUsd(usage.input ?? 0, (usage.output ?? 0) + (usage.reasoning ?? 0))
}

export function turnCostUsd(
  mode: OutputMode,
  metrics: GenuiTurnLine | null,
  suggestionUsage?: Usage | null
): number {
  const high = R1D_TURN_USD[mode].high
  const answer = metrics
    ? tokensUsd(metrics.inputTokens, metrics.outputTokens + metrics.reasoningTokens) +
      (metrics.unpricedSteps ?? 0) * high
    : high
  return answer + suggestionUsd(suggestionUsage, high)
}

export function estimateUsd(modes: OutputMode[], turnsPerMode: number): TurnRate {
  return modes.reduce(
    (sum, mode) => ({
      expected: sum.expected + turnsPerMode * R1D_TURN_USD[mode].expected,
      high: sum.high + turnsPerMode * R1D_TURN_USD[mode].high,
    }),
    { expected: 0, high: 0 }
  )
}
