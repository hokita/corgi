import { log } from '../log'
import type { OutputMode } from '../ui/outputMode'

export interface TurnSummary {
  mode: OutputMode
  requestedMode: OutputMode
  effectiveMode: OutputMode
  steps: number
  unpricedSteps: number
  inputTokens: number
  outputTokens: number
  reasoningTokens: number
  firstTextMs: number | null
  firstUiMs: number | null
  totalMs: number
  toolRenderCalls: number
  toolInvalidCalls: number
  blocks: number
  rendered: number
  fallbacks: number
  failureCodes: string[]
  partialFailures: number
  overflow: number
  nearMissFences: number
}

export interface BlockFailureSummary {
  mode: OutputMode
  code: string
  component?: string
  rule?: string
  path?: string
}

export type MetricsSink = (summary: TurnSummary, failures: BlockFailureSummary[]) => void

export const logMetrics: MetricsSink = (summary, failures) => {
  log.info('genui.turn', { ...summary })
  for (const failure of failures) log.info('genui.block_failure', { ...failure })
}
