import type { ModelAdapter, StructuredRequest, Usage } from '../core/model'
import { titleOf, titleRequest } from '../core/ModelTitleGenerator'
import { parseSuggestions, suggestionDeadline, suggestionRequest } from '../core/suggestions'
import type { GeminiModels } from '../providers/gemini/config'
import type { OutputMode } from '../ui/outputMode'
import { priceText, tokensUsd, usageUsd } from './cost'
import { QUOTA_STATUSES, errorClass, errorStatus } from './evalTurn'
import type { ModePrompt } from './evalTurn'
import type { EvalRecord } from './summarize'

type Purpose = StructuredRequest['purpose']
type ReplayModels = Pick<GeminiModels, 'title' | 'suggestions'>

const MAX_TITLE_CHARACTERS = 50
const SUGGESTION_TIMEOUT_ERROR = 'SuggestionTimeout'
const EXPECTED_CALL = { input: 1500, output: 100 }
const HIGH_CALL = { input: 2000, output: 1000 }

interface TurnKey {
  id: string
  mode: OutputMode
  run: string
}

export interface ReplayCall extends TurnKey {
  purpose: Purpose
  request: StructuredRequest
}

export interface ReplayResult extends TurnKey {
  purpose: Purpose
  model: string
  valid: boolean
  output: string | string[] | null
  usage?: Usage
  error?: string
  errorStatus?: number
}

interface ReplaySummaryRow {
  purpose: Purpose
  model: string
  calls: number
  valid: number
  errors: number
}

function hasFinalReply(record: EvalRecord): boolean {
  return record.error === undefined && record.message.content.trim() !== ''
}

export function replayCalls(
  records: EvalRecord[],
  prompts: ModePrompt[],
  modes: OutputMode[]
): ReplayCall[] {
  const textOf = new Map(prompts.map((p) => [p.id, p.text]))
  return records
    .filter((r) => modes.includes(r.mode) && hasFinalReply(r))
    .flatMap((r): ReplayCall[] => {
      const text = textOf.get(r.id)
      if (text === undefined) {
        throw new Error(`Record ${r.id} ${r.mode} ${r.run} has no prompt in modePrompts.json`)
      }
      const key = { id: r.id, mode: r.mode, run: r.run }
      return [
        { ...key, purpose: 'title', request: titleRequest(text) },
        { ...key, purpose: 'suggestions', request: suggestionRequest([], text, r.message.content) },
      ]
    })
}

function isTitleValue(value: unknown): boolean {
  return titleOf(value).trim() !== ''
}

function isSuggestionValue(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || !('suggestions' in value)) return false
  const { suggestions } = value
  return Array.isArray(suggestions) && suggestions.every((s) => typeof s === 'string')
}

function shown(purpose: Purpose, value: unknown): string | string[] {
  return purpose === 'title'
    ? titleOf(value).trim().slice(0, MAX_TITLE_CHARACTERS)
    : parseSuggestions(value)
}

async function replayOne(
  adapter: ModelAdapter,
  call: ReplayCall,
  model: string
): Promise<ReplayResult> {
  const head = { id: call.id, mode: call.mode, run: call.run, purpose: call.purpose, model }
  let usage: Usage | undefined
  const withUsage = (): { usage?: Usage } => (usage ? { usage } : {})
  const deadline = call.purpose === 'suggestions' ? suggestionDeadline() : undefined
  try {
    const value = await adapter.generateStructured({
      ...call.request,
      ...(deadline && { signal: deadline.signal }),
      onUsage: (reported) => {
        usage = reported
      },
    })
    const valid = call.purpose === 'title' ? isTitleValue(value) : isSuggestionValue(value)
    return { ...head, valid, output: shown(call.purpose, value), ...withUsage() }
  } catch (err) {
    const status = errorStatus(err)
    return {
      ...head,
      valid: false,
      output: null,
      ...withUsage(),
      error: deadline?.signal.aborted ? SUGGESTION_TIMEOUT_ERROR : errorClass(err),
      ...(status !== undefined && { errorStatus: status }),
    }
  } finally {
    deadline?.release()
  }
}

export async function replayAll(
  adapter: ModelAdapter,
  calls: ReplayCall[],
  models: ReplayModels
): Promise<{ results: ReplayResult[]; stoppedBy?: ReplayResult }> {
  const results: ReplayResult[] = []
  for (const call of calls) {
    const done = await replayOne(adapter, call, models[call.purpose])
    results.push(done)
    if (done.errorStatus !== undefined && QUOTA_STATUSES.includes(done.errorStatus)) {
      return { results, stoppedBy: done }
    }
  }
  return { results }
}

export function replaySummary(results: ReplayResult[]): ReplaySummaryRow[] {
  const rows = new Map<string, ReplaySummaryRow>()
  for (const r of results) {
    const key = `${r.purpose}\t${r.model}`
    const row = rows.get(key) ?? {
      purpose: r.purpose,
      model: r.model,
      calls: 0,
      valid: 0,
      errors: 0,
    }
    row.calls++
    if (r.valid) row.valid++
    if (r.error !== undefined) row.errors++
    rows.set(key, row)
  }
  return [...rows.values()]
}

export function replayEstimateUsd(
  calls: ReplayCall[],
  models: ReplayModels
): { expected: number; high: number } {
  return calls.reduce(
    (sum, call) => {
      const model = models[call.purpose]
      return {
        expected: sum.expected + tokensUsd(model, EXPECTED_CALL.input, EXPECTED_CALL.output),
        high: sum.high + tokensUsd(model, HIGH_CALL.input, HIGH_CALL.output),
      }
    },
    { expected: 0, high: 0 }
  )
}

export function replayBasis(models: ReplayModels): string {
  return `1,500 / 100 tokens per call expected, 2,000 / 1,000 high; title ${priceText(models.title)}, suggestions ${priceText(models.suggestions)}`
}

export function replaySpentUsd(results: ReplayResult[]): number {
  return results.reduce(
    (sum, r) =>
      sum +
      (r.usage
        ? usageUsd(r.model, r.usage)
        : tokensUsd(r.model, HIGH_CALL.input, HIGH_CALL.output)),
    0
  )
}
