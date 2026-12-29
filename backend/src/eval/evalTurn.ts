import type { AIProvider, StreamItem } from '../providers/AIProvider'
import { PartAssembler } from '../core/parts'
import { partEvents } from '../core/streamParts'
import type { PartFeatures } from '../core/streamParts'
import type { OutputMode } from '../ui/outputMode'
import type { MetricsSink } from '../core/metrics'
import type { EvalItem, EvalRecord, GenuiTurnLine, TurnTiming } from './summarize'
import type { EvalModels } from './runModels'

export interface ModePrompt {
  id: string
  category: string
  text: string
  uiSuited: boolean
}

const ALL_FEATURES: PartFeatures = { activity: true, reasoning: true, sources: true, ui: true }

const UI_PART_COMPONENTS = [
  'table',
  'bar_chart',
  'line_chart',
  'flowchart',
  'state_diagram',
  'sequence_diagram',
  'flashcards',
  'openui',
  'a2ui',
]

export class TurnLineCapture {
  private readonly lines = new Map<OutputMode, GenuiTurnLine>()

  readonly sink: MetricsSink = (summary) => {
    this.lines.set(summary.requestedMode, { event: 'genui.turn', ...summary })
  }

  take(mode: OutputMode): GenuiTurnLine | null {
    const line = this.lines.get(mode) ?? null
    this.lines.delete(mode)
    return line
  }
}

export async function evalExecutor(name: string): Promise<Record<string, unknown>> {
  if (name === 'get_english_mistakes') return { mistakes: [] }
  if (name.startsWith('get_')) return { error: 'Not available in the mode eval.' }
  return { ok: true }
}

export function errorClass(err: unknown): string {
  return err instanceof Error ? err.constructor.name : typeof err
}

export function errorStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null || !('status' in err)) return undefined
  return typeof err.status === 'number' ? err.status : undefined
}

export const QUOTA_STATUSES = [402, 429]

export function quotaStop(records: EvalRecord[]): EvalRecord | undefined {
  return records.find((record) =>
    [record.errorStatus, record.suggestionErrorStatus].some(
      (status) => status !== undefined && QUOTA_STATUSES.includes(status)
    )
  )
}

export function storedMessage(
  items: EvalItem[],
  error?: string,
  timing?: TurnTiming
): EvalRecord['message'] {
  let clock = 0
  const parts = new PartAssembler(() => clock)
  items.forEach((item, i) => {
    clock = timing?.arrivedAtMs[i] ?? 0
    if (typeof item !== 'string' && (item.type === 'suggestions' || item.type === 'unknown_ui')) {
      return
    }
    partEvents(parts, item, ALL_FEATURES, UI_PART_COMPONENTS)
  })
  clock = timing?.endedAtMs ?? 0
  parts.close(error ? 'error' : 'done')
  return { content: parts.content, parts: parts.storedParts }
}

export async function evalTurn(
  loop: AIProvider,
  prompt: ModePrompt,
  mode: OutputMode,
  run: string,
  capture: TurnLineCapture,
  models?: EvalModels
): Promise<EvalRecord> {
  const items: StreamItem[] = []
  const arrivedAtMs: number[] = []
  const startedAt = Date.now()
  let error: string | undefined
  let status: number | undefined
  const suggestion: Pick<EvalRecord, 'suggestionErrorStatus' | 'suggestionUsage'> = {}
  const decodeErrors: string[] = []
  try {
    for await (const item of loop.chatStream([], prompt.text, evalExecutor, undefined, {
      outputMode: mode,
      requestedMode: mode,
      onDecodeErrors: (errors) => decodeErrors.push(...errors),
      onSuggestionError: (err) => {
        const status = errorStatus(err)
        if (status !== undefined) suggestion.suggestionErrorStatus = status
      },
      onSuggestionUsage: (usage) => {
        suggestion.suggestionUsage = usage ?? null
      },
    })) {
      items.push(item)
      arrivedAtMs.push(Date.now() - startedAt)
    }
  } catch (err) {
    error = errorClass(err)
    status = errorStatus(err)
  }
  const timing = { arrivedAtMs, endedAtMs: Date.now() - startedAt }
  return {
    id: prompt.id,
    mode,
    run,
    ...(models && { models }),
    metrics: capture.take(mode),
    items,
    message: storedMessage(items, error, timing),
    timing,
    ...(error && { error }),
    ...(status !== undefined && { errorStatus: status }),
    ...suggestion,
    ...(decodeErrors.length > 0 && { decodeErrors }),
  }
}
