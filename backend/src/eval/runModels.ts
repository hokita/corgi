import { summarize } from './summarize'
import type { EvalRecord, ModeSummary, SummarizeOptions } from './summarize'

export interface EvalModels {
  chat: string
  suggestions: string
}

const UNRECORDED = 'unrecorded'

function label(models: EvalModels | undefined): string {
  return models ? `${models.chat} + ${models.suggestions}` : UNRECORDED
}

export function runModels(records: EvalRecord[]): EvalModels | undefined {
  const labels = [...new Set(records.map((r) => label(r.models)))]
  if (labels.length > 1) {
    throw new Error(
      `Records ran on different models: ${labels.join(', ')}. Summarize each run folder on its own`
    )
  }
  return records[0]?.models
}

export interface EvalSummary {
  models?: EvalModels
  modes: ModeSummary[]
}

export function evalSummary(records: EvalRecord[], options: SummarizeOptions = {}): EvalSummary {
  const models = runModels(records)
  return { ...(models && { models }), modes: summarize(records, options) }
}
